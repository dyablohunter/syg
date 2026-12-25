// Tests the name dictionary in whole chats.
//   node scripts/names-bench.js ask [runs]   two scripted 10-question chats in every mode (paid); saves replies
//   node scripts/names-bench.js score        checks saved replies. RUNS THE RETURNED CODE: read bench/results/names-code.txt first
// Experiments: ask <runs> <tag> <eagerSaves> <turns> runs only the project chat with names, into names-<tag>.json; score <tag> checks it.
import { writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chat, cost } from './api.js';
import { count } from './tok.js';
import { pool, readJson } from './lib.js';
import { NameSession } from '../public/names.js';
import { BRIEF } from '../public/codec.js';

const [, , , , TAG, EAGER, TURNS] = process.argv, FILE = process.argv[2] === 'score' ? process.argv[3] : TAG;
const ONLY = process.env.SYG_SCENE, MODEL = 'deepseek-flash', MODES = { brief: {}, names: {}, 'names+recompress': { recompressEvery: 4 } };
const cases = readJson('bench/cases.json'), alphabet = readJson('public/codebook.json').alphabets.names;
if (TURNS) cases.projectChat.turns.length = +TURNS;
const SCENES = { project: cases.projectChat, bookshop: { private: [], turns: cases.longChat.map((q) => ({ q })) } };
const dir = new URL('../bench/results/', import.meta.url); mkdirSync(dir, { recursive: true });
const save = (f, d) => writeFileSync(new URL(f, dir), typeof d === 'string' ? d : JSON.stringify(d, null, 1));
const sum = (g, k) => g.reduce((a, r) => a + (r[k] || 0), 0), fence = (t) => /```\w*\n([^]*?)```/.exec(t)?.[1] ?? t;
const counts = async (texts) => texts.map(count);

async function run(scene, mode, n, seed) {
  const sc = SCENES[scene], turns = [];
  if (mode === 'brief') {
    const msgs = [{ role: 'system', content: `You are a helpful assistant. ${BRIEF}` }];
    for (const { q } of sc.turns) {
      msgs.push({ role: 'user', content: q });
      const r = await chat(msgs, { model: MODEL }); msgs.push({ role: 'assistant', content: r.text });
      turns.push({ text: r.text, wire: r.text, finish: r.finish, ...r.usage, decoded: count(r.text), usd: cost(r.usage, MODEL) });
    }
    return { scene, mode, n, turns };
  }
  const s = new NameSession({ alphabet, seed, count: counts, brief: true, ...MODES[mode] });
  for (const { q } of sc.turns) {
    const prep = await s.prepare(q, sc.private), sent = JSON.stringify(prep.messages).toLowerCase();
    const r = await chat(prep.messages, { model: MODEL }), d = s.commit(prep, r.text);
    const ideal = s.book.encode(d.text, { auto: false }); // the same reply with every known name as a symbol
    turns.push({ text: d.text, wire: r.text, sent: prep.content, finish: r.finish, ...r.usage, decoded: count(d.text), ideal: count(ideal), usd: cost(r.usage, MODEL),
      issues: d.issues.length, used: d.used.length, possible: s.book.decode(ideal).used.length, learned: prep.learned.map((e) => e.name), known: s.book.entries.length,
      recompressed: prep.recompressed, leaked: sc.private.filter((p) => sent.includes(p.toLowerCase())) });
  }
  return { scene, mode, n, turns, names: s.book.entries.map((e) => ({ name: e.private ? '(private)' : e.name, uses: e.uses, saves: e.saves })) };
}

if (process.argv[2] === 'ask') {
  const runs = +(process.argv[3] || 3), t0 = Date.now(), jobs = [];
  for (const scene of TAG ? ['project'] : ONLY ? [ONLY] : Object.keys(SCENES)) for (const mode of TAG ? ['names'] : Object.keys(MODES)) for (let n = 0; n < runs; n++) jobs.push(() => run(scene, mode, n, `${t0}-${scene}-${n}`));
  const fresh = await pool(jobs, jobs.length), chats = ONLY ? [...readJson('bench/results/names.json').filter((c) => c.scene !== ONLY), ...fresh] : fresh; // SYG_SCENE reruns one chat and keeps the other
  save(`names${TAG ? '-' + TAG : ''}.json`, chats);
  save(`names-code${TAG ? '-' + TAG : ''}.txt`, [...new Set(chats.filter((c) => c.scene === 'project').flatMap((c) => [1, 2, 3].map((i) => fence(c.turns[i].text))))].join('\n#################\n'));
  console.log(`${fresh.reduce((a, c) => a + c.turns.length, 0)} calls, ${((Date.now() - t0) / 1000).toFixed(0)}s, $${fresh.reduce((a, c) => a + sum(c.turns, 'usd'), 0).toFixed(4)}`);
} else if (process.argv[2] === 'score') {
  const chats = readJson(`bench/results/names${FILE ? '-' + FILE : ''}.json`), tmp = mkdtempSync(join(tmpdir(), 'syg-')), P = `const P=[{sku:'A',stockQuantity:2,reorderLevel:5},{sku:'B',stockQuantity:50,reorderLevel:5},{sku:'C',stockQuantity:0,reorderLevel:3}];const eq=(a,b)=>require('assert').deepStrictEqual(a,b);`;
  let file = 0;
  const runCode = (src, test) => new Promise((done) => {
    const f = join(tmp, `t${file++}.cjs`);
    writeFileSync(f, `${P}\n${src.replace(/^export (default )?/gm, '').replace(/^module\.exports.*$/gm, '')}\n;${test}`);
    execFile(process.execPath, [f], { timeout: 10000, cwd: tmp, env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH } }, (e) => done(!e));
  });
  await pool(chats.map((c) => async () => {
    const spec = SCENES[c.scene].turns;
    for (const [i, t] of c.turns.entries()) {
      const s = spec[i];
      t.ok = s.code ? await runCode([...(s.with || []), i].map((k) => fence(c.turns[k].text)).join('\n'), s.code) : (!s.must || s.must.every((p) => new RegExp(p).test(t.text))) && !s.mustNot?.some((p) => new RegExp(p).test(t.text));
      if (!t.ok) console.log('FAIL', c.scene, c.mode, 'run' + c.n, 'Q' + (i + 1), JSON.stringify(t.text.slice(0, 110)));
    }
  }), 6);
  rmSync(tmp, { recursive: true });
  const pct = (a, b) => (b ? Math.round((1 - a / b) * 100) + '%' : '–'), table = [], growth = [];
  for (const scene of Object.keys(SCENES)) {
    if (!chats.some((c) => c.scene === scene)) continue;
    const base = chats.filter((c) => c.scene === scene && c.mode === 'brief'), baseUsd = base.reduce((a, c) => a + sum(c.turns, 'usd'), 0) / base.length;
    for (const mode of Object.keys(MODES)) {
      if (!chats.some((c) => c.scene === scene && c.mode === mode)) continue;
      const cs = chats.filter((c) => c.scene === scene && c.mode === mode), t = cs.flatMap((c) => c.turns), n = cs.length, usd = sum(t, 'usd') / n, names = mode !== 'brief';
      table.push({ Chat: scene, Mode: mode, 'Checks passed': scene === 'project' ? `${t.filter((x) => x.ok).length} of ${t.length}` : '–', 'Reply tokens': Math.round(sum(t, 'out') / n), 'Same replies as plain text': Math.round(sum(t, 'decoded') / n),
        'Replies made smaller by': names ? pct(sum(t, 'out'), sum(t, 'decoded')) : '–', 'Most possible': names ? pct(sum(t, 'ideal'), sum(t, 'decoded')) : '–', 'Symbols used': names ? `${sum(t, 'used')} of ${sum(t, 'possible')}` : '–',
        'Names learned': names ? (cs.reduce((a, c) => a + c.turns.at(-1).known, 0) / n).toFixed(1) : '–', 'Undecodable marks': sum(t, 'issues'), 'Private leaks': names ? sum(t.map((x) => ({ l: x.leaked.length })), 'l') : '–',
        'Input tokens': Math.round((sum(t, 'hit') + sum(t, 'miss')) / n), 'From cache': pct(sum(t, 'miss'), sum(t, 'hit') + sum(t, 'miss')), 'Cost per chat': '$' + usd.toFixed(5), 'Versus plain': names ? ((usd / baseUsd - 1) * 100).toFixed(0) + '%' : '–' });
      if (names) growth.push({ Chat: scene, Mode: mode, ...Object.fromEntries(cs[0].turns.map((_, i) => [`Q${i + 1}`, pct(sum(cs.map((c) => c.turns[i]), 'out'), sum(cs.map((c) => c.turns[i]), 'decoded'))])) });
    }
  }
  console.table(table); console.log('Replies made smaller, question by question'); console.table(growth);
  const one = chats.find((c) => c.scene === 'project' && c.mode === 'names');
  if (FILE) { const q = (i) => chats.filter((c) => c.turns[i]?.ok).length; console.log('passed of', chats.length, '→', chats[0].turns.map((_, i) => `Q${i + 1}:${q(i)}`).join(' ')); }
  console.log('Names in one project chat:', one.names.map((e) => `${e.name}×${e.uses}`).join(', '));
  if (!FILE) writeFileSync(new URL('../bench/names-summary.json', import.meta.url), JSON.stringify({ table, growth }, null, 1) + '\n');
} else console.log('usage: node scripts/names-bench.js ask [runs] | score');
