// Two experiments on where names-as-symbols helps and where it hurts (paid, a few cents each).
//   node scripts/research.js meaning [model]   does a symbol with a definition keep the meaning of the name? The functions are known by name only.
//   node scripts/research.js handles [model]   long meaningless strings (ids, hashes, links) as handles whose value the AI is never told
//   node scripts/research.js tokens            what common short codes cost in DeepSeek tokens (free)
import { writeFileSync, mkdirSync } from 'node:fs';
import { chat, cost } from './api.js';
import { count } from './tok.js';
import { pool, readJson } from './lib.js';
import { rng } from '../public/codec.js';
import { NameBook, NameSession, systemPrompt } from '../public/names.js';

const [, , EXP, MODEL = 'deepseek-flash'] = process.argv, alphabet = readJson('public/codebook.json').alphabets.names;
const PLAIN = 'You are a helpful assistant.', sum = (g, k) => g.reduce((a, r) => a + r[k], 0), avg = (g, k) => Math.round(sum(g, k) / g.length);
const pick = (rand, list) => list[Math.floor(rand() * list.length)], shuffle = (rand, list) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const save = (name, data) => { const dir = new URL('../bench/results/', import.meta.url); mkdirSync(dir, { recursive: true }); writeFileSync(new URL(name, dir), JSON.stringify(data, null, 1)); };
async function ask(system, content, book) {
  const r = await chat([{ role: 'system', content: system }, { role: 'user', content }], { model: MODEL }), d = book ? book.decode(r.text) : { text: r.text, issues: [], used: [] };
  return { sent: content, wire: r.text, text: d.text, issues: d.issues.length, used: d.used.length, input: r.usage.hit + r.usage.miss, out: r.usage.out, plainOut: count(d.text), usd: cost(r.usage, MODEL) };
}

// ---------- 1. meaning: the only clue to what a function does is its name ----------
const digits = (x) => [...String(x)].map(Number);
const HELPERS = { // [what it does, needs an input of zero or more]
  doubleTheNumber: [(x) => x * 2], addFifteen: [(x) => x + 15], subtractSeven: [(x) => x - 7], multiplyByThree: [(x) => x * 3], squareTheNumber: [(x) => x * x],
  negateTheNumber: [(x) => -x], absoluteValueOf: [(x) => Math.abs(x)], incrementByOne: [(x) => x + 1], decrementByOne: [(x) => x - 1],
  largerOfNumberAndFifty: [(x) => Math.max(x, 50)], smallerOfNumberAndHundred: [(x) => Math.min(x, 100)], halveRoundingDown: [(x) => Math.floor(x / 2), true],
  sumOfDecimalDigits: [(x) => digits(x).reduce((a, b) => a + b, 0), true], reverseDecimalDigits: [(x) => +digits(x).reverse().join(''), true], countDecimalDigits: [(x) => digits(x).length, true],
  roundDownToNearestTen: [(x) => Math.floor(x / 10) * 10, true], remainderAfterDividingByNine: [(x) => x % 9, true],
};
const DISTRACTORS = ['tripleTheNumber', 'addTwenty', 'subtractNine', 'multiplyByFive', 'cubeTheNumber', 'incrementByTwo', 'decrementByThree', 'largerOfNumberAndTen', 'smallerOfNumberAndFifty', 'halveRoundingUp',
  'productOfDecimalDigits', 'sortDecimalDigits', 'firstDecimalDigit', 'lastDecimalDigit', 'roundUpToNearestTen', 'roundDownToNearestHundred', 'remainderAfterDividingBySeven', 'addThirty', 'subtractEleven', 'multiplyByFour',
  'quadrupleTheNumber', 'squareRootRoundedDown', 'differenceFromHundred', 'addFortyTwo', 'subtractFifteen', 'multiplyBySix', 'remainderAfterDividingByFive', 'sumOfSquaredDigits', 'largestDecimalDigit', 'smallestDecimalDigit'];
function pipeline(rand, depth) {
  for (;;) {
    const names = [], start = 2 + Math.floor(rand() * 39); let v = start, ok = true;
    for (let i = 0; i < depth && ok; i++) {
      const n = pick(rand, Object.keys(HELPERS).filter((k) => k !== names.at(-1))), [fn, positive] = HELPERS[n];
      if ((positive && v < 0) || (n === 'reverseDecimalDigits' && v % 10 === 0)) ok = false;
      else { v = fn(v); names.push(n); ok = Math.abs(v) <= 20000; }
    }
    if (ok && new Set(names).size >= Math.min(depth, 3)) return { names, start, truth: v, code: `const result = ${names.slice().reverse().join('(')}(${start}${')'.repeat(depth)};` }; // the first name is the innermost call
  }
}
async function meaning() {
  const rand = rng('meaning'), items = [3, 6].flatMap((depth) => Array.from({ length: 30 }, () => ({ depth, ...pipeline(rand, depth) })));
  const fns = Object.fromEntries(Object.entries(HELPERS).map(([k, v]) => [k, v[0]])); // every stored answer must match what the code really returns
  for (const it of items) if (new Function(...Object.keys(fns), it.code + '; return result;')(...Object.values(fns)) !== it.truth) throw new Error('bad item: ' + it.code);
  const jobs = items.flatMap((it, k) => ['names', 'symbols', 'symbols, long list'].map((cond) => async () => {
    const q = `These helper functions do exactly what their names say. Each takes one whole number and returns one whole number.\n\n\`\`\`js\n${it.code}\n\`\`\`\n\nWhat is the value of result? Work through it one call at a time, then finish with a line "ANSWER: " followed by the number.`;
    let r;
    if (cond === 'names') r = await ask(PLAIN, q);
    else {
      const book = new NameBook(alphabet, `m${k}`), list = shuffle(rng(`s${k}`), [...new Set(it.names), ...(cond === 'symbols' ? [] : [...Object.keys(HELPERS).filter((n) => !it.names.includes(n)), ...DISTRACTORS])]);
      for (const n of list) book.add(n);
      r = await ask(systemPrompt(), NameBook.block(book.entries) + book.encode(q, { auto: false }), book);
    }
    const got = [...r.text.matchAll(/ANSWER:\s*\**\s*(-?[\d,]+)/g)].at(-1)?.[1].replace(/,/g, '');
    return { cond, depth: it.depth, code: it.code, truth: it.truth, got, ok: got !== undefined && +got === it.truth, ...r };
  }));
  const rows = await pool(jobs, 24);
  save(`research-meaning-${MODEL}.json`, rows);
  console.table([3, 6].flatMap((depth) => ['names', 'symbols', 'symbols, long list'].map((cond) => { const g = rows.filter((r) => r.cond === cond && r.depth === depth); return { 'Calls in a row': depth, Written: cond, Right: `${g.filter((r) => r.ok).length} of ${g.length}`, 'Symbols not turned back': sum(g, 'issues'), 'Reply tokens': avg(g, 'out'), 'Same reply with names': avg(g, 'plainOut'), 'Input tokens': avg(g, 'input') }; })));
  for (const r of rows.filter((x) => !x.ok).slice(0, 8)) console.log('WRONG', r.cond, r.code, 'truth', r.truth, 'got', r.got, '|', JSON.stringify(r.wire.slice(0, 260)));
  console.log(`${rows.length} calls, $${sum(rows, 'usd').toFixed(4)}`);
}

// ---------- 2. handles: strings that mean nothing and must be copied exactly ----------
const hex = (rand, n) => Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(rand() * 16)]).join('');
function builds(rand) {
  const files = Array.from({ length: 6 }, () => `services/${pick(rand, ['billing', 'inventory', 'shipping', 'accounts'])}/src/${pick(rand, ['handlers', 'workers', 'routes'])}/${pick(rand, ['invoices', 'refunds', 'stock', 'labels'])}/${pick(rand, ['Recalculate', 'Validate', 'Archive', 'Publish'])}${pick(rand, ['Tax', 'Batch', 'Ledger', 'Parcel'])}${pick(rand, ['Handler', 'Job', 'Step'])}${hex(rand, 2)}.ts`);
  return Array.from({ length: 12 }, (_, i) => ({
    id: `${hex(rand, 8)}-${hex(rand, 4)}-4${hex(rand, 3)}-a${hex(rand, 3)}-${hex(rand, 12)}`, commit: hex(rand, 40),
    log: `https://ci.example.test/pipelines/${10000000 + Math.floor(rand() * 9e7)}/jobs/${10000000 + Math.floor(rand() * 9e7)}/artifacts/build-output.log?token=${hex(rand, 16)}`,
    file: files[i < 6 ? i : Math.floor(rand() * 6)], status: pick(rand, ['passed', 'passed', 'failed', 'failed', 'cancelled']), seconds: 40 + i * 7 + Math.floor(rand() * 6) + (i % 3) * 90, owner: pick(rand, ['Ana', 'Ben', 'Chloe', 'Dev']),
  }));
}
function questions(b, rand) {
  const failed = b.filter((x) => x.status === 'failed'), slow = b.reduce((a, x) => (x.seconds > a.seconds ? x : a)), owner = pick(rand, [...new Set(b.map((x) => x.owner))]);
  const shared = pick(rand, b.filter((x) => b.some((y) => y !== x && y.file === x.file)));
  return [
    { q: 'Give a JSON array with one object for every failed build. Each object has the keys "id" and "log".', want: failed.flatMap((x) => [x.id, x.log]) },
    { q: 'Which file did the slowest build change? Reply with the path only.', want: [slow.file] },
    { q: `List the commit hashes of the builds owned by ${owner}, one per line and nothing else.`, want: b.filter((x) => x.owner === owner).map((x) => x.commit) },
    { q: 'Make a Markdown table with the columns id and status for all 12 builds.', want: b.map((x) => x.id) },
    { q: `Which other builds changed the same file as build ${shared.id}? Reply with their ids, one per line and nothing else.`, want: b.filter((x) => x !== shared && x.file === shared.file).map((x) => x.id), allow: [shared.id] },
  ];
}
const WORDS = ['otter', 'maple', 'cobalt', 'harbor', 'falcon', 'pepper', 'willow', 'marble', 'copper', 'meadow', 'lantern', 'saddle', 'velvet', 'walnut', 'pebble', 'garnet', 'thistle', 'ember', 'cedar', 'breeze', 'anchor', 'basil', 'canyon', 'dune', 'fern', 'glacier', 'hazel', 'iris', 'jasper', 'kelp',
  'lotus', 'mango', 'nectar', 'olive', 'pine', 'quartz', 'raven', 'sage', 'tulip', 'umber', 'violet', 'wren', 'yarrow', 'zinc', 'acorn', 'birch', 'clover', 'daisy', 'flint', 'grove', 'heron', 'ivy', 'juniper', 'koala', 'lark', 'moss', 'nutmeg', 'onyx', 'plum', 'reef'];
const NOTE = 'Long ids, commit hashes, links and file paths in this chat are written as short handles, such as id-otter or a bare file name. Write each handle exactly as given. A program puts the full value back afterwards.';
const BOTH = 'Long ids, commit hashes, links and file paths in this chat are each followed by a short handle in ⟨⟩. Use the full values to understand and compare. When you write one of them in your reply, write only its handle, without the ⟨⟩ and without the full value. A program puts the full value back afterwards.';
const CONDS = ['full strings', 'symbols', 'word handles', 'read full, write handle', 'read full, write symbol', 'chat'];
/** Handles that say what they are and need no list: id-otter, commit-maple, log-cobalt, and the bare file name for a path. */
function wordHandles(b, seed) {
  const words = shuffle(rng(seed), WORDS), map = new Map(); let w = 0;
  for (const x of b) { map.set(x.id, `id-${words[w++]}`); map.set(x.commit, `commit-${words[w++]}`); map.set(x.log, `log-${words[w++]}`); map.set(x.file, x.file.split('/').at(-1)); }
  const back = new Map([...map].flatMap(([v, h]) => [[h, v], [v, v]])), // a value the AI wrote in full stays as it is
     swap = (t, m) => t.replace(new RegExp([...m.keys()].sort((a, c) => c.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|'), 'g'), (k) => m.get(k));
  return { map, encode: (t) => swap(t, map), both: (t, m = map) => swap(t, new Map([...m].map(([v, k]) => [v, `${v} ⟨${k}⟩`]))), decode: (t) => ({ text: swap(t, back), issues: [...t.matchAll(/\b(?:id|commit|log)-[a-z]+\b/g)].filter((m) => !back.has(m[0])), used: [] }) };
}
async function handles() {
  const rand = rng('handles'), jobs = [];
  for (let d = 0; d < +(process.argv[4] || 6); d++) {
    const b = builds(rand), all = [...new Set(b.flatMap((x) => [x.id, x.commit, x.log, x.file]))];
    for (const [k, { q, want, allow = [] }] of questions(b, rand).entries()) for (const cond of CONDS.filter((c) => !process.argv[5] || c === process.argv[5])) jobs.push(async () => {
      const text = `Here are 12 builds:\n\n${JSON.stringify(b, null, 1)}\n\n${q}`;
      let r;
      if (cond === 'full strings') r = await ask(PLAIN, text);
      else if (cond === 'chat') { // the real chat code, which learns at most 10 names from this message
        const s = new NameSession({ alphabet, seed: `c${d}-${k}`, count: async (t) => t.map(count) }), p = await s.prepare(text);
        r = await ask(p.messages[0].content, p.content, s);
      }
      else if (cond === 'read full, write handle') { const h = wordHandles(b, `w${d}-${k}`), bare = { decode: (t) => h.decode(t.replace(/[⟨⟩]/g, '')) }; r = await ask(`${PLAIN} ${BOTH}`, h.both(text), bare); }
      else if (cond === 'read full, write symbol') {
        const h = wordHandles(b, `w${d}-${k}`), book = new NameBook(alphabet, `h${d}-${k}`), m = new Map([...h.map.keys()].map((v) => [v, book.add(v).sym]));
        r = await ask(`${PLAIN} ${BOTH}`, h.both(text, m), { decode: (t) => book.decode(t.replace(/[⟨⟩]/g, '')) });
      }
      else if (cond === 'word handles') { const h = wordHandles(b, `w${d}-${k}`); r = await ask(`${PLAIN} ${NOTE}`, h.encode(text), h); }
      else {
        const book = new NameBook(alphabet, `h${d}-${k}`);
        for (const x of b) { book.add(x.id, { hidden: true, hint: 'id' }); book.add(x.commit, { hidden: true, hint: 'commit hash' }); book.add(x.log, { hidden: true, hint: 'link' }); book.add(x.file); } // a path means something, so the AI is told it
        r = await ask(systemPrompt(), NameBook.block(book.entries) + book.encode(text, { auto: false }), book);
      }
      const found = all.filter((v) => r.text.includes(v)), extra = found.filter((v) => !want.includes(v) && !allow.includes(v)), missing = want.filter((v) => !found.includes(v));
      const lookalikes = [...r.text.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b[0-9a-f]{40}\b|https?:\/\/[^\s"'`|)>\]]+|services\/[\w/.-]+\.ts/g)].map((m) => m[0].replace(/[.,;]+$/, ''));
      return { cond, set: d, question: k + 1, ok: !extra.length && !missing.length && lookalikes.every((v) => all.includes(v)), extra: extra.length, missing: missing.length, miscopied: lookalikes.filter((v) => !all.includes(v)).length, copied: lookalikes.length, ...r };
    });
  }
  const rows = await pool(jobs, 20);
  save(`research-handles-${MODEL}${process.argv[5] ? '-' + process.argv[5].replace(/\W+/g, '-') : ''}.json`, rows);
  console.table(CONDS.map((cond) => { const g = rows.filter((r) => r.cond === cond); if (!g.length) return {}; return { Written: cond, Right: `${g.filter((r) => r.ok).length} of ${g.length}`, 'Strings copied': sum(g, 'copied'), 'Copied wrongly': sum(g, 'miscopied'), 'Symbols not turned back': sum(g, 'issues'), 'Input tokens': avg(g, 'input'), 'Reply tokens': avg(g, 'out'), 'Cost per question': '$' + (sum(g, 'usd') / g.length).toFixed(5) }; }));
  console.table([1, 2, 3, 4, 5].map((k) => Object.fromEntries([['Question', k], ...CONDS.flatMap((cond) => { const g = rows.filter((r) => r.cond === cond && r.question === k); return [[`${cond}: right`, `${g.filter((r) => r.ok).length} of ${g.length}`], [`${cond}: reply tokens`, avg(g, 'out')]]; })])));
  for (const r of rows.filter((x) => !x.ok).slice(0, 8)) console.log('WRONG', r.cond, 'set', r.set, 'Q' + r.question, 'extra', r.extra, 'missing', r.missing, '|', JSON.stringify(r.wire.slice(0, 220)));
  console.log(`${rows.length} calls, $${sum(rows, 'usd').toFixed(4)}`);
}

if (EXP === 'meaning') await meaning();
else if (EXP === 'handles') await handles();
else if (EXP === 'tokens') console.table(['S1', '$A1', '#N4', '[1]', '[PERSON_1]', '[ORG_2]', 'doc_1', 'url_4', alphabet[0], 'calculateInvoiceTax', 'invoice', 'React', '3f2b8c1e-9a4d-4e7b-a1c2-5d6e7f8091ab', 'https://example.test/a/b?c=1'].map((s) => ({ Text: s, 'Tokens alone': count(s), 'Tokens after a space': count(' ' + s) })));
else console.log('Say which experiment: meaning, handles or tokens.');
