// node scripts/bench.js ask [modes] [runs]   question test and 10-turn chats (paid); saves replies.
//                                 With modes (comma list), only those are replaced in the saved results
// node scripts/bench.js score   checks saved replies. RUNS THE RETURNED CODE: read bench/results/code.txt first
import { writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chat, cost } from './api.js';
import { count } from './tok.js';
import { makeMode, pool, readJson } from './lib.js';
const RUNS = +(process.argv[4] || 3), only = process.argv[3]?.split(',');
const MODES = [['plain'], ['brief'], ['tables'], ['tables-brief'], ['compact', { size: 150, alphabet: 'hangul' }], ['sealed']];
const { questions, longChat } = readJson('bench/cases.json');
const dir = new URL('../bench/results/', import.meta.url); mkdirSync(dir, { recursive: true });
const save = (f, d) => writeFileSync(new URL(f, dir), typeof d === 'string' ? d : JSON.stringify(d, null, 1));
const sum = (g, k) => g.reduce((a, r) => a + r[k], 0);
const fence = (t) => /```\w*\n([^]*?)```/.exec(t)?.[1] ?? t;

if (process.argv[2] === 'ask') {
  const t0 = Date.now(), qa = [], convs = [];
  for (const [name, o] of MODES) if (!only || only.includes(name)) for (let run = 0; run < RUNS; run++) {
    const m = makeMode(name, `${t0}-${run}`, o), sys = { role: 'system', content: m.system };
    questions.forEach((c, id) => qa.push(async () => {
      const r = await chat([sys, { role: 'user', content: m.enc(c.q) }]), d = m.dec(r.text);
      return { mode: name, run, id, type: c.type, wire: r.text, text: d.text, issues: d.issues.length, finish: r.finish, ...r.usage, usd: cost(r.usage, 'deepseek-flash') };
    }));
    convs.push(async () => {
      const msgs = [sys], turns = [];
      for (const q of longChat) {
        msgs.push({ role: 'user', content: m.enc(q) });
        const r = await chat(msgs), d = m.dec(r.text); msgs.push({ role: 'assistant', content: r.text });
        turns.push({ q, wire: r.text, text: d.text, issues: d.issues.length, finish: r.finish, ...r.usage, decoded: count(d.text), usd: cost(r.usage, 'deepseek-flash') });
      }
      return { mode: name, run, turns };
    });
  }
  const [a, b] = await Promise.all([pool(qa, 12), pool(convs, convs.length)]);
  const keep = (f) => (only ? readJson('bench/results/' + f).filter((r) => !only.includes(r.mode)) : []);
  save('qa.json', [...keep('qa.json'), ...a]); save('long.json', [...keep('long.json'), ...b]);
  save('code.txt', [...new Set(a.filter((r) => r.type === 'code').map((r) => fence(r.text)))].join('\n#################\n'));
  console.log(`${a.length + b.length * longChat.length} calls, ${((Date.now() - t0) / 1000).toFixed(0)}s, $${(sum(a, 'usd') + b.reduce((s, c) => s + sum(c.turns, 'usd'), 0)).toFixed(4)}`);
} else if (process.argv[2] === 'score') {
  const tmp = mkdtempSync(join(tmpdir(), 'syg-'));
  const runCode = (r, c, i) => new Promise((done) => {
    const js = c.lang === 'js', f = join(tmp, `t${i}.${js ? 'cjs' : 'py'}`);
    const src = fence(r.text).replace(/^export (default )?/gm, '');
    writeFileSync(f, js ? `const eq=(a,b)=>require('assert').deepStrictEqual(a,b);\n${src}\n;${c.test}` : `${src}\n${c.test}\n`);
    execFile(js ? process.execPath : 'python', js ? [f] : ['-I', f], { timeout: 10000, cwd: tmp, env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH } }, (e) => done(!e));
  });
  const check = async (r, i) => {
    const c = questions[r.id], t = r.text;
    if (c.test) return runCode(r, c, i);
    if (c.must?.some((p) => !new RegExp(p, 'i').test(t)) || c.mustNot?.some((p) => new RegExp(p, 'i').test(t))) return false;
    if (c.mdRows) return t.trim().split('\n').filter((l) => /^\|.*\|$/.test(l)).length === c.mdRows + 2;
    if (c.rows) try {
      const v = JSON.parse(fence(t));
      return v.length === c.rows && v.every((o) => c.keys.every((k) => k in o)) && v.some((o) => Object.entries(c.has).every(([k, x]) => o[k] === x));
    } catch { return false; }
    return true;
  };
  const qa = readJson('bench/results/qa.json'), long = readJson('bench/results/long.json');
  const ok = await pool(qa.map((r, i) => () => check(r, i)), 6); rmSync(tmp, { recursive: true });
  qa.forEach((r, i) => { r.ok = ok[i]; });
  qa.filter((r) => !r.ok).forEach((r) => console.log('FAIL', r.mode, r.type, 'q' + r.id, 'run' + r.run, JSON.stringify(r.text.slice(0, 160))));
  const names = MODES.map((m) => m[0]);
  const Q = names.flatMap((mode) => ['prose', 'code', 'data'].map((type) => { const g = qa.filter((r) => r.mode === mode && r.type === type); return { Mode: mode, Content: type, Correct: `${g.filter((r) => r.ok).length} of ${g.length}`, 'Reply tokens per answer': Math.round(sum(g, 'out') / g.length), 'Undecodable marks': sum(g, 'issues') }; }));
  const plain = long.filter((c) => c.mode === 'plain');
  const base = plain.reduce((s, c) => s + sum(c.turns, 'usd'), 0) / plain.length;
  const C = names.map((mode) => { const cs = long.filter((c) => c.mode === mode), n = cs.length, t = cs.flatMap((c) => c.turns), usd = sum(t, 'usd'); return { Mode: mode, 'Reply tokens': Math.round(sum(t, 'out') / n), 'After decoding': Math.round(sum(t, 'decoded') / n), 'Input tokens': Math.round((sum(t, 'hit') + sum(t, 'miss')) / n), 'From cache': Math.round(sum(t, 'hit') / (sum(t, 'hit') + sum(t, 'miss')) * 100) + '%', 'Cost per chat': '$' + (usd / n).toFixed(5), 'Versus plain': ((usd / n / base - 1) * 100).toFixed(0).replace('-0', '0') + '%', Range: cs.map((c) => (sum(c.turns, 'usd') * 1000).toFixed(2)).sort().join(' / ') + ' m$', 'Undecodable marks': sum(t, 'issues') }; });
  console.table(Q); console.table(C); save('summary.json', { 'Question test': Q, '10-turn chat (average)': C });
} else console.log('usage: node scripts/bench.js ask | score');
