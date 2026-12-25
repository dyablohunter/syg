import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NameBook, NameSession, candidates, isData, learn } from '../public/names.js';
import { PRIVATE, maybeNames, privateParts } from '../public/detect.js';

const alphabet = JSON.parse(readFileSync(new URL('../public/codebook.json', import.meta.url))).alphabets.names;
const count = async (texts) => texts.map((t) => Math.ceil(t.trim().length / 4));
const book = () => { const b = new NameBook(alphabet, 'seed'); b.setTerms(['Ana Pop', 'Ana']); for (const n of ['getLowStockProducts', '@tanstack/react-query', 'Tidewater Inventory', 'stock']) b.add(n); return b; };
const sym = (b, n) => b.byName.get(n).sym;

test('names become symbols and come back exactly', () => {
  const b = book(), t = 'Call getLowStockProducts(stock) from @tanstack/react-query in Tidewater Inventory. restock, stocks and stock_1 stay.';
  const w = b.encode(t);
  assert.equal(w, `Call ${sym(b, 'getLowStockProducts')}(${sym(b, 'stock')}) from ${sym(b, '@tanstack/react-query')} in ${sym(b, 'Tidewater Inventory')}. restock, stocks and stock_1 stay.`);
  assert.deepEqual(b.decode(w), { text: t, issues: [], used: ['getLowStockProducts', 'stock', '@tanstack/react-query', 'Tidewater Inventory'].map((n) => b.byName.get(n)) });
});

test('private values never reach the wire and are restored', () => {
  const b = book(), t = 'Ana Pop (ana.pop@example.com, +40 721 555 010, 0721 555 010, (555) 123-4567) and ANA: https://ex.com/a?b=1. Banana, 2026-12-25, 139 820 000, 3.14159 and v0.12.3 stay.';
  const w = b.encode(t);
  assert.doesNotMatch(w, /ana\.pop|721|555|ex\.com|\bAna\b|ANA/);
  assert.match(w, /Banana, 2026-12-25, 139 820 000, 3\.14159 and v0\.12\.3 stay\./);
  assert.equal(b.decode(w).text, t);
  assert.doesNotMatch(NameBook.block(b.entries), /Ana|ana\.pop|721|ex\.com/);
  assert.match(NameBook.block(b.entries), /: private email address\n/);
});

test('round trip is exact on awkward and random text', () => {
  const b = book(), [x, y] = [sym(b, 'stock'), sym(b, 'getLowStockProducts')], free = b.pool[0], free2 = b.pool[1];
  const samples = ['', ' ', '¦', '¦¦x', x, x + y, `${x} ${y}`, free, free + free2, x + free, free + x + free2, `안녕하세요 stock`, `stock${free}${free2}`, `${free}${free2}stock`, `${free}${free2} Ana`, `Ana${free}${free2}`, `${free}${free2}a@b.co${free}${free2}`, '🙂stock🙂', 'stock\nstock\tstock', 'Ana Pop Ana', 'a@b.co+40 721 555 010', 'getLowStockProducts.stock', '中文 stock'];
  for (const s of samples) { const r = b.decode(b.encode(s)); assert.equal(r.text, s, JSON.stringify(s)); assert.deepEqual(r.issues, []); }
  const bits = ['stock', 'getLowStockProducts', '@tanstack/react-query', 'Tidewater Inventory', 'Ana', 'ana pop', 'a@b.co', 'https://x.y/z', '+40 721 555 010', x, y, ...[...alphabet].slice(0, 12), '¦', ' ', ' ', '.', '(', ')', '\n', 'x', '_', '9', '🙂', '中', '-'];
  let s = 11; const rnd = (n) => (s = (s * 48271) % 2147483647) % n;
  for (let k = 0; k < 3000; k++) {
    const t = Array.from({ length: 1 + rnd(12) }, () => bits[rnd(bits.length)]).join(''), fresh = k % 3 ? book() : b; // random text invents private values, and a book holds 260 symbols
    if (b.pool.length < 20) break;
    assert.equal(fresh.decode(fresh.encode(t)).text, t, JSON.stringify(t));
  }
});

test('what the AI may write: Korean words, joined symbols, mistakes', () => {
  const b = book(), x = sym(b, 'stock'), y = sym(b, 'getLowStockProducts'), free = b.pool[0];
  assert.equal(b.decode(`${x}Value and ${x}${y}`).text, 'stockValue and stockgetLowStockProducts');
  assert.equal(b.decode(`${free}${x} ¦${x}`).text, `${free}${x} ${x}`); // a Korean word, and an escaped character
  assert.equal(b.decode(free).issues.length, 1);
  assert.equal(b.decode('a¦').issues.length, 1);
});

test('streaming output only ever grows', () => {
  const b = book(), free = b.pool[0];
  for (const t of ['Ana uses stock and getLowStockProducts 🙂 ¦', `${free}${free} stock ${free}`]) {
    const w = b.encode(t), full = b.decode(w).text;
    for (let i = 0; i <= w.length; i++) assert.ok(full.startsWith(b.decode(w.slice(0, i), { final: false }).text), JSON.stringify(w.slice(0, i)));
  }
});

test('finds name-like strings', () => {
  const found = candidates(['Mira Testescu uses inventory.getLowStockProducts and src/server/routes/inventory.ts. Midnight in the Archive by Mira Testescu costs 12.50 in 2026.']);
  for (const n of ['Mira Testescu', 'getLowStockProducts', 'inventory.getLowStockProducts', 'src/server/routes/inventory.ts', 'Midnight in the Archive']) assert.ok(found.has(n), n);
  assert.equal(found.get('Mira Testescu'), 2); assert.equal(found.get('getLowStockProducts'), 1);
  for (const n of ['2026', '12.50', 'in', 'the']) assert.ok(!found.has(n), n);
});

test('learns repeated and long names, never private ones', async () => {
  const b = new NameBook(alphabet, 's'); b.setTerms(['Mira Testescu']);
  const messages = [{ role: 'user', text: 'I am Mira Testescu (mira@example.test). Mira Testescu wants calculateReorderQuantity and a helper.' }, { role: 'assistant', text: 'The warehouseSnapshot object helps. Use warehouseSnapshot twice. A helper is a helper.' }];
  const added = (await learn(b, messages, count)).map((e) => e.name);
  assert.deepEqual(added.sort(), ['warehouseSnapshot']); // repeated; calculateReorderQuantity appears once and not in the newest user message
  messages.push({ role: 'user', text: 'Now write calculateReorderQuantity(product) in src/lib/stock.ts with its minimumOrderSize.' });
  assert.deepEqual((await learn(b, messages, count)).map((e) => e.name).sort(), ['calculateReorderQuantity', 'src/lib/stock.ts']); // a function and a path, but not the bare property
  assert.ok(b.entries.every((e) => e.private === /Mira|mira@/.test(e.name)));
});

test('a chat: symbols are introduced once, survive a failed send, and history can be re-compressed', async () => {
  const s = new NameSession({ alphabet, seed: 'k', count }), terms = ['Mira Testescu'];
  const first = await s.prepare('I am Mira Testescu. Please write calculateReorderQuantity() for me.', terms);
  assert.match(first.content, /^«names\n.: private name\n.=calculateReorderQuantity\n»\n/); assert.doesNotMatch(JSON.stringify(first.messages), /Mira/);
  const again = await s.prepare('I am Mira Testescu. Please write calculateReorderQuantity() for me.', terms); // the first send failed
  assert.equal(again.content, first.content);
  const fn = s.book.byName.get('calculateReorderQuantity').sym, me = s.book.byName.get('Mira Testescu').sym;
  assert.equal(s.commit(again, `Sure ${me}: function ${fn}(p) { return warehouseSnapshot(p) + warehouseSnapshot(p); }`).text, 'Sure Mira Testescu: function calculateReorderQuantity(p) { return warehouseSnapshot(p) + warehouseSnapshot(p); }');
  const second = await s.prepare('Explain calculateReorderQuantity again.', terms);
  assert.deepEqual(second.learned.map((e) => e.name), ['warehouseSnapshot']); assert.match(second.content, /^«names\n.=warehouseSnapshot\n»\nExplain .{1} again\.$/);
  s.commit(second, 'It doubles the snapshot.');
  assert.ok(s.recompress());
  assert.match(s.wire[0].content, /^«names\n(.+\n){3}»\nI am .\. Please write .\(\) for me\.$/); assert.doesNotMatch(s.wire[1].content, /warehouseSnapshot|Mira/); assert.doesNotMatch(JSON.stringify(s.wire), /Mira/);
  s.wire[0].content = s.wire[0].content.replace(/^«names\n[^]*?»\n/, '');
  assert.deepEqual(s.wire.map((m) => s.book.decode(m.content).text), s.plain.map((m) => m.text));
  assert.doesNotMatch((await s.prepare('And now?', terms)).content, /«names/);
});

test('the rules are sent only once a name has a symbol', async () => {
  const s = new NameSession({ alphabet, seed: 'k', count, brief: true }), a = alphabet[0], b = alphabet[1];
  const first = await s.prepare(`Why is the sky blue? ${a} ¦`);
  assert.equal(first.ruled, false); assert.equal(first.content, `Why is the sky blue? ${a} ¦`); // sent as written
  assert.deepEqual(first.messages.map((m) => m.role), ['system', 'user']); assert.doesNotMatch(first.messages[0].content, /symbol/); assert.match(first.messages[0].content, /brief/);
  const d = s.commit(first, `Light scatters. ${b}`);
  assert.deepEqual([d.text, d.issues.length, d.used.length], [`Light scatters. ${b}`, 0, 0]); assert.equal(s.recompress(), false);
  const second = await s.prepare('Now write calculateReorderQuantity(product) for me.');
  assert.equal(second.ruled, true); assert.match(second.messages[0].content, /«names»/); assert.match(second.content, /^«names\n.=calculateReorderQuantity\n»\nNow write .\(product\) for me\.$/);
  const fn = s.book.byName.get('calculateReorderQuantity').sym;
  assert.ok(fn !== a && fn !== b); // characters already seen as ordinary text are never handed out as symbols
  assert.equal(s.commit(second, `function ${fn}(product) {}`).text, 'function calculateReorderQuantity(product) {}');
  const mail = await new NameSession({ alphabet, seed: 'k', count }).prepare('Write to mira@example.test');
  assert.equal(mail.ruled, true); assert.doesNotMatch(JSON.stringify(mail.messages), /mira@/); // a private value alone switches the rules on
});

test('pasted data stays in full, except private values, and escaped symbols are repaired', async () => {
  const s = new NameSession({ alphabet, seed: 'k', count }), row = (i) => `  { "id": "3f2b8c1e-9a4d-4e7b-a1c2-5d6e7f8091a${i}", "file": "src/server/routes/inventory.ts", "by": "Mira Testescu" }`;
  const text = `Here are builds:\n[\n${[1, 2, 3].map(row).join(',\n')}\n]\nWhich changed src/server/routes/inventory.ts?`, p = await s.prepare(text, ['Mira Testescu']);
  assert.ok(isData(text) && !isData('Write calculateReorderQuantity(p, q), then explain it.\nThanks, really, very, much'));
  assert.equal(p.learned.length, 0); assert.equal(p.content.split('src/server/routes/inventory.ts').length, 5); assert.doesNotMatch(p.content, /Mira/); assert.equal(s.decode(p.body).text, text);
  s.commit(p, 'src/server/routes/inventory.ts and src/server/routes/inventory.ts'); assert.equal((await s.prepare('Now write calculateReorderQuantity(p).')).learned.map((e) => e.name).join(), 'calculateReorderQuantity');
  const f = s.book.byName.get('calculateReorderQuantity').sym; assert.equal(s.decode(`¦${f}(p)`).text, 'calculateReorderQuantity(p)');
  s.book.noteLiteral(f); assert.equal(s.decode(`¦${f}`).text, f); // a letter the chat really uses keeps its escape
});

test('digits inside an id are not a phone number, real phone numbers still are', () => {
  const b = new NameBook(alphabet, 'k');
  for (const id of ['01234567-5e3e-4142-afb4-94e6042ec5dc', 'aa1c6e60-0766-4123-8394-012345678901']) assert.equal(b.encode(id), id);
  for (const phone of ['+40 721 555 012', '0721 555 012', '0721-555-012', '0721555012', '(555) 010-1234']) for (const end of ['.', ',', '', ' please', '!\n', ')']) { const w = b.encode(`Call ${phone}${end}`); assert.doesNotMatch(w, /\d/); assert.equal(b.decode(w).text, `Call ${phone}${end}`); }
});

test('many kinds of private values are hidden, ordinary text and code is not', () => {
  const hidden = { 'My card is 4111 1111 1111 1111.': '4111', 'Pay to DE89 3704 0044 0532 0130 00 today': 'DE89', 'SSN 123-45-6789': '6789', 'password: Blue$ky42': 'Blue', 'The PIN for this door is 4821.': '4821', 'server 203.0.113.42 is down': '203', 'host 2001:db8::8a2e:370:7334': '8a2e', 'mac 00:1A:2B:3C:4D:5E': '1A', 'She was born on 5 March 1990.': '1990', 'Account number: 99812345': '99812345', 'I live at 12 Green Hill Road, Apt 4': 'Green', 'use sk-test-abcdefghij1234567890': 'abcdef', 'DB is postgres://bob:hunter2@db.example.com/x': 'hunter2', 'My name is Maria Ionescu': 'Maria', 'call +33 1 23 45 67 89': '45', 'Dear Mrs. Popescu,': 'Popescu' };
  for (const [t, part] of Object.entries(hidden)) { const b = new NameBook(alphabet, 'k'), w = b.encode(t); assert.ok(!w.includes(part), `${t} -> ${w}`); assert.equal(b.decode(w).text, t); }
  for (const t of ['Meet at 10:30:45 on 2026-12-25.', 'Version 1.2.3.4 and v0.12.3', 'Listen on 127.0.0.1:3000', 'const total = price * 1000000;', 'type User = { password: string }', 'password = process.env.DB_PASS', 'std::vector<int> a; a::b', '139 820 000 people', 'Dear Team,', 'It costs 1,250.00 in 2026']) assert.equal(new NameBook(alphabet, 'k').encode(t), t);
});

test('a half-recognised value is hidden whole when it is listed', () => {
  const b = new NameBook(alphabet, 'k'); b.setTerms(['Villa 7, 12 Green Road, Block C']);
  assert.doesNotMatch(b.encode('Send it to Villa 7, 12 Green Road, Block C please'), /Villa|Green|Block/);
});

test('a word marked private later is also removed from the earlier chat', async () => {
  const s = new NameSession({ alphabet, seed: 'k', count });
  const first = await s.prepare('Harborlight Logistics GmbH uses calculateReorderQuantity(p). Harborlight Logistics GmbH pays.');
  assert.match(first.content, /=Harborlight Logistics GmbH/); s.commit(first, 'Harborlight is a fine name.');
  const second = await s.prepare('Shorten calculateReorderQuantity.', ['Harborlight']);
  assert.ok(second.late); assert.doesNotMatch(JSON.stringify(second.messages), /Harborlight/i); assert.match(JSON.stringify(second.messages), /calculateReorderQuantity/);
  const third = (s.commit(second, 'Done.'), await s.prepare('And now?', ['Harborlight']));
  assert.equal(third.late, false); assert.doesNotMatch(JSON.stringify(third.messages), /Harborlight/i);
  const odd = await new NameSession({ alphabet, seed: 'k', count }).prepare('My name and the symbol', ['name', 'symbol', 'private']); assert.doesNotMatch(odd.body, /name|symbol/); // words the rules use too
});

test('possible names are pointed out, not decided', () => {
  assert.deepEqual(maybeNames("I'm Maria Ionescu from Harborlight Logistics. Ask Radu Pop about Monday"), ['Maria Ionescu', 'Harborlight Logistics', 'Radu Pop']);
  assert.deepEqual(maybeNames('Why is the sky blue? Explain gravity.'), []);
});

test('very long pastes stay fast', () => {
  for (const t of ['a'.repeat(2e5), 'password is my the '.repeat(1e4), '1234 '.repeat(4e4), 'Maria Ionescu '.repeat(1e4), 'ab:cd:'.repeat(3e4), 'account number '.repeat(1e4)]) { const from = performance.now(); for (const _ of privateParts(t, PRIVATE)); maybeNames(t); assert.ok(performance.now() - from < 2000, t.slice(0, 20)); }
});
