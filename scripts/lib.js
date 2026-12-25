import { readFileSync } from 'node:fs';
import { makeBook, systemPrompt, decode, encode, readable, BRIEF } from '../public/codec.js';
export const readJson = (f) => JSON.parse(readFileSync(new URL('../' + f, import.meta.url), 'utf8'));
const cb = readJson('public/codebook.json');
/** A mode turns text into wire and back. Plain modes are the identity. */
export function makeMode(name, seed, opts = {}) {
  if (name === 'plain' || name === 'brief') return { name, system: 'You are a helpful assistant.' + (name === 'brief' ? ' ' + BRIEF : ''), enc: (t) => t, dec: (t) => ({ text: t, issues: [] }), readable: () => 1 };
  const brief = name.endsWith('-brief');
  const book = makeBook(cb, { seed, mode: name.replace('-brief', ''), ...opts });
  return { name, system: systemPrompt(book, { brief }), enc: (t) => encode(t, book), dec: (t) => decode(t, book), readable };
}
/** Run jobs with limited concurrency, keeping order. */
export async function pool(jobs, n = 10) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < jobs.length) { const k = i++; out[k] = await jobs[k](); } }));
  return out;
}
export function charErrors(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1]));
    prev = cur;
  }
  return prev[b.length] / Math.max(1, a.length);
}
