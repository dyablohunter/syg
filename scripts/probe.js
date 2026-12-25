// Copy test: the model rewrites a known text in SYG; we decode it locally and compare.
import { writeFileSync, mkdirSync } from 'node:fs';
import { chat, cost } from './api.js';
import { count } from './tok.js';
import { makeMode, pool, readJson, charErrors } from './lib.js';
const runs = +(process.argv[2] || 1), only = process.argv[3]?.split(','), model = process.argv[4] || 'deepseek-flash', thinking = process.argv[5] === 'think';
const tag = (model === 'deepseek-flash' ? '' : '-pro') + (thinking ? '-think' : '');
const V = { plain: ['plain'], brief: ['brief'], tables: ['tables'], 'tables-brief': ['tables-brief'], 'compact-150-cjk': ['compact', { size: 150 }], 'compact-150-hangul': ['compact', { size: 150, alphabet: 'hangul' }], 'compact-full-cjk': ['compact'], 'compact-full-hangul': ['compact', { alphabet: 'hangul' }], 'sealed-cjk': ['sealed'] };
const corpus = readJson('bench/corpus.json'), jobs = [];
for (const [v, [name, o]] of Object.entries(V)) if (!only || only.includes(v)) for (let r = 0; r < runs; r++) {
  const m = makeMode(name, `copy-${r}`, o);
  for (const c of corpus) jobs.push(async () => {
    const res = await chat([{ role: 'system', content: m.system }, { role: 'user', content: `Reply with exactly the following text and nothing else.\n\n${c.text}` }], { model, thinking, max_tokens: thinking ? 16000 : 4000 });
    const d = m.dec(res.text);
    return { v, type: c.type, run: r, exact: d.text.trim() === c.text, cer: charErrors(c.text, d.text.trim()), issues: d.issues.length, out: res.usage.out, visible: count(res.text), reasoning: res.usage.reasoning, usd: cost(res.usage, model), plain: count(c.text), best: count(m.enc(c.text)), readable: m.readable(res.text, d.text), finish: res.finish, wire: res.text, decoded: d.text, want: c.text };
  });
}
const t0 = Date.now(), rows = await pool(jobs, 12);
mkdirSync(new URL('../bench/results/', import.meta.url), { recursive: true });
writeFileSync(new URL(`../bench/results/copy-${runs}x${tag}.json`, import.meta.url), JSON.stringify(rows, null, 1));
const table = [];
for (const v of Object.keys(V)) for (const type of ['prose', 'code', 'data']) {
  const g = rows.filter((r) => r.v === v && r.type === type); if (!g.length) continue;
  const s = (k) => g.reduce((a, r) => a + r[k], 0);
  table.push({ variant: v, type, exact: `${g.filter((r) => r.exact).length}/${g.length}`, 'char err %': +(s('cer') / g.length * 100).toFixed(2), issues: s('issues'), 'billed out': s('out'), 'of which thinking': s('reasoning'), plain: s('plain'), 'saved %': +((1 - s('out') / s('plain')) * 100).toFixed(1), 'ceiling %': +((1 - s('best') / s('plain')) * 100).toFixed(1), 'readable %': Math.round(s('readable') / g.length * 100) });
}
console.table(table); console.log(`${model}${thinking ? ' thinking' : ''}: $${rows.reduce((a, r) => a + r.usd, 0).toFixed(4)}, visible tokens ${rows.reduce((a, r) => a + r.visible, 0)}, ${rows.length} calls, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
