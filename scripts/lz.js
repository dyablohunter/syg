// Two checks of "teach the AI a real compression algorithm in the first prompt":
//   node scripts/lz.js bounds         best case if the AI could run zip-style compression perfectly (free)
//   node scripts/lz.js copy [model]   can the AI follow LZ77 (the core of zip) taught in the prompt? (paid)
import zlib from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { chat, cost } from './api.js';
import { count } from './tok.js';
import { pool, readJson, charErrors } from './lib.js';

// LZ77 over words: 「B,N」 copies N words starting B words back. A word carries the spacing after it.
const units = (t) => t.match(/^\s+|\S+\s*/g) || [];
export function lzDecode(wire) {
  let out = '', at = 0; const issues = [];
  for (const m of wire.matchAll(/「(\d+),(\d+)」/g)) {
    out += wire.slice(at, m.index); at = m.index + m[0].length;
    const u = units(out), b = +m[1], n = +m[2];
    if (b < 1 || b > u.length || n < 1 || n > 5000) { issues.push(m[0]); out += m[0]; continue; }
    for (let k = 0; k < n; k++) { u.push(u[u.length - b]); out += u.at(-1); }
  }
  return { text: out + wire.slice(at), issues, refs: [...wire.matchAll(/「/g)].length };
}
/** Greedy encoder that uses a reference only when it costs fewer tokens: the most this format can save. */
export function lzEncode(text) {
  const u = units(text); let wire = '';
  for (let i = 0; i < u.length;) {
    let best = 0, back = 0;
    for (let j = 0; j < i; j++) { let n = 0; while (i + n < u.length && u[j + n] === u[i + n]) n++; if (n && n >= best) { best = n; back = i - j; } }
    const ref = `「${back},${best}」`;
    if (best >= 3 && count(ref) < count(u.slice(i, i + best).join(''))) { wire += ref; i += best; } else wire += u[i++];
  }
  return wire;
}
const SAMPLE = `Step 1: open the settings page and click the blue button at the top.
Step 2: open the settings page and click the red button at the top.
Step 3: open the settings page and click the green button at the top.
Then close the window.`;
const SYSTEM = `You are a helpful assistant. This chat uses LZ, a text compression method. A program expands your replies, so write every reply in LZ.

RULES
1. A word is any run of characters without spaces or line breaks. Punctuation attached to it is part of the word, and so are the spaces or line breaks after it.
2. When the next 4 or more words, with their spacing, are exactly the same as words that appear earlier in this reply, do not write them again. Write 「B,N」 instead. B is how many words back the earlier copy starts, counted from where you are now. N is how many words to copy.
3. Write everything else normally. Keep all line breaks and indentation.

EXAMPLE
Normal:
${SAMPLE}
LZ:
${lzEncode(SAMPLE)}`;

const corpus = readJson('bench/corpus.json');
for (const c of [...corpus, { text: SAMPLE }]) if (lzDecode(lzEncode(c.text)).text !== c.text || c.text.includes('「')) throw new Error('LZ round trip');
const sum = (g, k) => g.reduce((a, r) => a + r[k], 0), pct = (now, was) => +((1 - now / was) * 100).toFixed(1);

if (process.argv[2] === 'copy') {
  const model = process.argv[3] || 'deepseek-flash';
  const rows = await pool(corpus.map((c) => async () => {
    const r = await chat([{ role: 'system', content: SYSTEM }, { role: 'user', content: `Reply with exactly the following text and nothing else.\n\n${c.text}` }], { model });
    const d = lzDecode(r.text);
    return { type: c.type, exact: d.text.trim() === c.text, cer: charErrors(c.text, d.text.trim()), refs: d.refs, bad: d.issues.length, out: r.usage.out, plain: count(c.text), best: count(lzEncode(c.text)), usd: cost(r.usage, model), wire: r.text, decoded: d.text, want: c.text };
  }), 12);
  writeFileSync(new URL(`../bench/results/lz-${model}.json`, import.meta.url), JSON.stringify(rows, null, 1));
  console.table(['prose', 'code', 'data'].map((type) => { const g = rows.filter((r) => r.type === type); return { model, type, exact: `${g.filter((r) => r.exact).length}/${g.length}`, 'char err %': +(sum(g, 'cer') / g.length * 100).toFixed(1), 'references written': sum(g, 'refs'), 'saved %': pct(sum(g, 'out'), sum(g, 'plain')), 'most possible %': pct(sum(g, 'best'), sum(g, 'plain')) }; }));
  console.log(`$${sum(rows, 'usd').toFixed(4)}`);
} else {
  // 4,096 characters that are one token each: every symbol carries 12 bits.
  const alpha = []; for (let c = 0x4e00; c <= 0x9fff && alpha.length < 4096; c++) if (count(String.fromCodePoint(c)) === 1) alpha.push(String.fromCodePoint(c));
  const pack = (buf) => { let bits = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); let s = ''; for (let i = 0; i < bits.length; i += 12) s += alpha[parseInt(bits.slice(i, i + 12).padEnd(12, '0'), 2)]; return s; };
  const brotli = (t) => zlib.brotliCompressSync(Buffer.from(t), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT } });
  const VOCAB_BITS = Math.log2(129283);
  const measure = (texts) => { const r = { plain: 0, zip: 0, brotliSymbols: 0, floor: 0 }; for (const t of texts) { const b = brotli(t); r.plain += count(t); r.zip += count(zlib.gzipSync(t, { level: 9 }).toString('base64')); r.brotliSymbols += count(pack(b)); r.floor += Math.ceil(b.length * 8 / VOCAB_BITS); } return r; };
  const chats = readJson('bench/results/long.json').filter((c) => c.mode === 'brief');
  const groups = { 'Explanations (4 answers)': corpus.filter((c) => c.type === 'prose').map((c) => c.text), 'Code (4 answers)': corpus.filter((c) => c.type === 'code').map((c) => c.text), 'Tables and JSON (4 answers)': corpus.filter((c) => c.type === 'data').map((c) => c.text),
    '10-question chat, each answer alone': chats.flatMap((c) => c.turns.map((t) => t.text)), '10-question chat as one stream': chats.map((c) => c.turns.map((t) => t.text).join('\n\n')) };
  console.table(Object.entries(groups).map(([name, texts]) => { const m = measure(texts), f = (v) => `${v} (${v > m.plain ? '+' : ''}${Math.round((v / m.plain - 1) * 100)}%)`; return { Content: name, 'Plain tokens': m.plain, 'zip, printed as text': f(m.zip), 'Best compressor, 12 bits per token': f(m.brotliSymbols), 'Floor: every token fully used': f(m.floor) }; }));
}
