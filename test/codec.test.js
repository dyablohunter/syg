import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBook, encode, decode, systemPrompt } from '../public/codec.js';
import { Vault } from '../public/vault.js';

const cb = JSON.parse(readFileSync(new URL('../public/codebook.json', import.meta.url)));
const books = [
  makeBook(cb, { seed: 'a', mode: 'compact' }),
  makeBook(cb, { seed: 'b', mode: 'sealed' }),
  makeBook(cb, { seed: 'c', mode: 'compact', alphabet: 'hangul', size: 150 }),
];
const samples = [
  '', ' ', 'the', 'The', 'THE', ' the', 'the ', 'the  the', 'The the The', 'etc. the cat. The cat', 'in order to\nin order to',
  'In order to win, you can use the code. It is "the" (for example) one/the other.', 'other-the _the_ **the** `the`x', 'the"the"the', "it's the dog's",
  'I think I am. i am', '- the first\n- The second\n1. the third\n# For example', 'the1 1the the 1 1 the', 'theé éthe the é',
  '中文 the 가 ¦ «x» «a=b» ▲json a|b\n1|2\n▲', '🙂the🙂 the 🙂', '⟨P1⟩ the ⟨P2⟩',
  'function f(a) {\n    if (a) {\n\treturn a.length;  \n    }\n}\n\n\n```\n', 'def f(self):\n    for i in range(len(x)):\n        self.x = 1\r\n',
  '| a | b |\n|---|---|\n| the | 1 |\n| x | |\n', '| a | b |\n|---|---|\n| the first | 中 |',
  'Data:\n' + JSON.stringify([{ id: 1, n: 'the | pipe', z: null }, { id: 2.5, n: '12', z: 'true' }, { id: '', n: '"q"', z: '¦中▲«' }], null, 2) + '\nthe end of the list.',
  '[\n  {\n    "a": 68.0,\n    "b": 1e5\n  }\n]', '| a | b |\n|----|:--|\n| the | 1 |',
  JSON.stringify([{ a: 'x\ny' }], null, 2), JSON.stringify([{ a: [1] }], null, 2), JSON.stringify([{ a: '' }], null, 2),
];

test('round trip is exact', () => {
  for (const b of books) for (const s of samples) {
    const r = decode(encode(s, b), b);
    assert.equal(r.text, s); assert.deepEqual(r.issues, []);
  }
});

test('round trip is exact on random text', () => {
  const bits = [...cb.entries.slice(0, 400).map((e) => e.t), ' ', ' ', '\n', '. ', ', ', '"', '(', ')', '-', '中', '¦', '«', '»', '▲', '|', 'x', '9', '🙂', 'The', '\t'];
  let s = 7; const rnd = (n) => (s = (s * 48271) % 2147483647) % n;
  for (let k = 0; k < 5000; k++) {
    const t = Array.from({ length: 1 + rnd(14) }, () => bits[rnd(bits.length)]).join('');
    const b = books[k % books.length];
    assert.equal(decode(encode(t, b), b).text, t);
  }
});

test('streaming output only ever grows', () => {
  for (const b of books) {
    const wires = [...samples.map((s) => encode(s, b)), '«a=long name» and «a» then «a»', 'x ▲json a|b\n1|2\n▲ y', 'a ¦中 🙂'];
    for (const w of wires) {
      const full = decode(w, b).text;
      for (let i = 0; i <= w.length; i++) assert.ok(full.startsWith(decode(w.slice(0, i), b, { final: false }).text), JSON.stringify(w.slice(0, i)));
    }
  }
});

test('shortcuts, lenient spacing and unknown symbols', () => {
  const b = books[0], sym = [...b.bySymbol.values()].find((e) => e.text === 'in order to').sym;
  assert.equal(decode('«a=calculateTotal»(x) + «a»(y)', b).text, 'calculateTotal(x) + calculateTotal(y)');
  assert.equal(decode(`go ${sym} win`, b).text, 'go in order to win');
  assert.equal(decode(`go${sym}win`, b).text, 'go in order to win');
  for (const w of ['«zz»', '龘', '«a=b', '¦', '▲json a|b\n1\n▲']) assert.ok(decode(w, b).issues.length, w);
});

test('seed changes the key and is reproducible', () => {
  const k = (seed) => systemPrompt(makeBook(cb, { seed }));
  assert.equal(k('one'), k('one')); assert.notEqual(k('one'), k('two'));
});

test('vault hides and restores private values', () => {
  const v = new Vault(); v.setTerms(['Ana Pop', 'Ana']);
  const t = 'Ana Pop (ana.pop@example.com, +40 721 555 010) and ANA, see https://ex.com/a?b=1. Banana ⟨P1⟩ 2026 3.14159';
  const m = v.mask(t);
  assert.doesNotMatch(m, /ana\.pop|721|ex\.com|\bAna\b|ANA/); assert.match(m, /Banana/); assert.match(m, /2026 3\.14159/);
  assert.equal(v.unmask(m), t);
});

test('tables written the way models write them are packed', () => {
  for (const s of ['[\n  {\n    "a": 68.0\n  }\n]', '| a | b |\n|---|---|\n| the | 1 |']) assert.match(encode(s, books[0]), /^▲/);
});
