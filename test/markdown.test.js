import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, inline } from '../public/markdown.js';

test('splits an answer into readable blocks', () => {
  const b = parse('# Title\nHello **you**\nagain\n\n- one\n  - two\n1. three\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nlet a = 1;\n```\n[\n  {\n    "a": 1\n  }\n]\nend');
  assert.deepEqual(b.map((x) => x.t), ['h', 'p', 'li', 'li', 'li', 'table', 'code', 'code', 'p']);
  assert.equal(b[1].text, 'Hello **you**\nagain'); assert.equal(b[3].depth, 1); assert.equal(b[4].mark, '1.');
  assert.deepEqual(b[5], { t: 'table', head: ['a', 'b'], rows: [['1', '2']] });
  assert.equal(b[6].text, 'let a = 1;'); assert.deepEqual(JSON.parse(b[7].text), [{ a: 1 }]);
});
test('unfinished code still shows while it is being written', () => {
  assert.deepEqual(parse('```js\nlet a'), [{ t: 'code', lang: 'js', text: 'let a' }]);
});
test('no text is lost', () => {
  for (const s of ['a | b', '| lonely |', '[', '{\nx', '#nohash', '2 * 3 * 4', '**open', '> quote', '`']) assert.ok(parse(s).map((b) => b.text ?? '').join('').length >= s.replace(/^> /, '').length, s);
  assert.deepEqual(inline('2 * 3 * 4'), [{ t: 'text', text: '2 * 3 * 4' }]);
  assert.deepEqual(inline('a **b** `c*d*`').map((x) => x.t), ['text', 'strong', 'text', 'code']);
});
