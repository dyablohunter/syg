// Tokens saved by a perfect encoder: an upper bound no model can beat on this codebook (shortcuts excluded).
import { readFileSync } from 'node:fs';
import { makeBook, encode, decode, readable, systemPrompt } from '../public/codec.js';
import { count } from './tok.js';
const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const cb = read('../public/codebook.json'), corpus = read('../bench/corpus.json');
for (const o of [{ mode: 'compact', size: 150 }, { mode: 'compact' }, { mode: 'compact', alphabet: 'hangul' }, { mode: 'sealed' }]) {
  const b = makeBook(cb, { seed: 's1', ...o }), row = { ...o, keyTokens: count(systemPrompt(b)) };
  for (const type of ['prose', 'code', 'data']) {
    let p = 0, w = 0, r = 0, n = 0;
    for (const c of corpus.filter((x) => x.type === type)) {
      const e = encode(c.text, b); if (decode(e, b).text !== c.text) throw new Error('round trip');
      p += count(c.text); w += count(e); r += readable(e, c.text); n++;
    }
    row[type] = `-${((1 - w / p) * 100).toFixed(1)}%`; row[type + ' readable'] = `${Math.round(r / n * 100)}%`;
  }
  console.log(JSON.stringify(row));
}
