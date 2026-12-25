// SYG codec: deterministic text <-> wire. No dependencies; runs in browsers and Node.
//
// Wire format
//   symbol        one CJK/Hangul character standing for a codebook entry
//   ¦x            literal character x (used for any reserved character)
//   «n=text»      writes text and names it n;  «n» writes it again
//   ▲json a|b / rows / ▲   table expanded to a JSON array of objects
//   ▲md a|b   / rows / ▲   table expanded to a Markdown table
// Word entries ('w') add their own leading space and sentence capital; code entries ('c') are exact.

export const ESC = '¦', TABLE = '▲';
const MARKS = '¦«»▲';
const isSymbol = (c) => (c >= '\u4e00' && c <= '\u9fff') || (c >= '\uac00' && c <= '\ud7a3');
const isReserved = (c) => MARKS.includes(c) || isSymbol(c);
const isAlnum = (c) => !!c && /[\p{L}\p{N}]/u.test(c) && !isSymbol(c);
const NUMLIKE = /^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)$/;

// ---------- session key ----------
export function rng(seed) { // xmur3 hash into mulberry32
  let h = 1779033703 ^ seed.length;
  for (const ch of seed) { h = Math.imul(h ^ ch.codePointAt(0), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Build a session book. The seed decides which symbol gets which meaning. */
export function makeBook(codebook, { seed, mode = 'compact', alphabet = 'cjk', size = Infinity }) {
  // 'tables' mode has no codebook: only shortcuts and packed tables.
  const entries = mode === 'tables' ? [] : codebook.entries.filter((e) => mode === 'sealed' || e.saves > 0).slice(0, size);
  const symbols = [...codebook.alphabets[alphabet]].slice(0, entries.length);
  if (symbols.length < entries.length) throw new Error(`alphabet ${alphabet} has only ${symbols.length} symbols for ${entries.length} entries`);
  const rand = rng(String(seed));
  for (let i = symbols.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [symbols[i], symbols[j]] = [symbols[j], symbols[i]];
  }
  const bySymbol = new Map(), byFirst = new Map();
  entries.forEach((e, i) => {
    const item = { sym: symbols[i], text: e.t, kind: e.k };
    bySymbol.set(item.sym, item);
    const k = e.t[0].toLowerCase();
    if (!byFirst.has(k)) byFirst.set(k, []);
    byFirst.get(k).push(item);
  });
  for (const list of byFirst.values()) list.sort((a, b) => b.text.length - a.text.length);
  return { mode, bySymbol, byFirst };
}

// ---------- shared rendering rule ----------
const tail = (s) => s.slice(-40);
function wordContext(before) {
  const prev = before.slice(-1);
  const lead = prev === '' || /[\s([{"'`“‘/*_-]/.test(prev) ? '' : ' ';
  const ctx = tail(before) + lead;
  const atStart = (before.length <= 40 && /^[ \t]*$/.test(ctx)) ||
    /\n[ \t]*(?:(?:[-*+>]|\d+\.|#+)[ \t]+)?\**$/.test('\n' + (before.length <= 40 ? ctx : 'x' + ctx)) ||
    /[.!?]["')*]*\s+\**$/.test(ctx);
  return { lead, atStart };
}
const renderWord = ({ lead, atStart }, text) => lead + (atStart ? text[0].toUpperCase() + text.slice(1) : text);

// ---------- decode ----------
function splitCells(row) {
  const cells = ['']; 
  for (let i = 0; i < row.length; i++) {
    if (row[i] === ESC && i + 1 < row.length) cells[cells.length - 1] += row[i] + row[++i];
    else if (row[i] === '|') cells.push('');
    else cells[cells.length - 1] += row[i];
  }
  return cells;
}
const renderMd = (head, rows) =>
  {
  const [h, ...b] = [head, ...rows].map((r) => `| ${r.join(' | ')} |`);
  return [h, `|${head.map(() => '---|').join('')}`, ...b].join('\n');
};
// Numbers keep their written form (68.0 stays 68.0), so JSON is assembled as text.
const renderJson = (head, rows) => `[\n${rows.map((r) =>
  `  {\n${r.map((v, k) => `    ${JSON.stringify(head[k])}: ${jsonValue(v)}`).join(',\n')}\n  }`).join(',\n')}\n]`;
function jsonValue(s) {
  if (NUMLIKE.test(s)) return s;
  if (s.startsWith('"')) { try { const v = JSON.parse(s); if (typeof v === 'string') return JSON.stringify(v); } catch { /* plain text */ } }
  return JSON.stringify(s);
}

/**
 * Decode wire text. With final=false, incomplete trailing constructs are held back, so the
 * result is always a prefix of the finished text. `issues` lists anything not decodable.
 */
export function decode(wire, book, { final = true } = {}) {
  let out = '', afterSymbol = false;
  const issues = [], macros = new Map();
  const lit = (s) => { if (afterSymbol && isAlnum(s[0])) out += ' '; out += s; afterSymbol = false; };
  const bad = (raw, why) => { issues.push({ start: out.length, end: out.length + raw.length, raw, why }); out += raw; afterSymbol = false; };

  const run = (src, top) => {
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      const last = i === src.length - 1;
      if (c === ESC) {
        if (last) { if (!top || final) bad(c, 'dangling escape'); return; }
        lit(src[++i]);
      } else if (c === '«') {
        let j = i + 1;
        while (j < src.length && src[j] !== '»') j += src[j] === ESC ? 2 : 1;
        if (j >= src.length) { if (top && !final) return; bad(src.slice(i), 'unclosed shortcut'); return; }
        const body = src.slice(i + 1, j), m = /^(\w{1,8})=([^]*)$/.exec(body);
        if (m) {
          const from = out.length;
          run(m[2], false);
          macros.set(m[1], out.slice(from));
        } else if (macros.has(body)) lit(macros.get(body) || '');
        else bad(src.slice(i, j + 1), 'undefined shortcut');
        i = j;
      } else if (c === TABLE) {
        const m = /^▲(json|md) ([^\n]*)\n((?:[^▲¦]|¦[^])*)▲/.exec(src.slice(i));
        if (!m) {
          if (top && !final && /^▲(?:j(?:s(?:o(?:n)?)?)?|m(?:d)?)?(?:$| )/.test(src.slice(i))) return;
          bad(c, 'malformed table'); continue;
        }
        const sub = (s) => { const r = decode(s, book); if (r.issues.length) r.issues.forEach((x) => issues.push({ start: out.length, end: out.length, raw: x.raw, why: x.why + ' in table' })); return r.text; };
        const head = splitCells(m[2]).map(sub);
        const rows = m[3].split('\n').filter((r) => r !== '').map((r) => splitCells(r).map(sub));
        if (rows.some((r) => r.length !== head.length)) bad(m[0], 'table row has wrong number of cells');
        else if (m[1] === 'md') lit(renderMd(head, rows));
        else lit(renderJson(head, rows));
        i += m[0].length - 1;
      } else if (book.bySymbol.has(c)) {
        const e = book.bySymbol.get(c);
        if (e.kind === 'c') { out += e.text; afterSymbol = false; }
        else { out += renderWord(wordContext(out.slice(-41)), e.text); afterSymbol = true; }
      } else if (isReserved(c)) bad(c, 'unknown symbol');
      else {
        if (last && top && !final && c >= '\ud800' && c <= '\udbff') return; // half an emoji
        lit(c);
      }
    }
  };
  run(wire, true);
  return { text: out, issues };
}

// ---------- encode ----------
function encodeSpan(text, book) {
  let wire = '', i = 0, afterSymbol = false;
  while (i < text.length) {
    const c = text[i];
    const before = text.slice(Math.max(0, i - 41), i);
    const keys = c === ' ' ? [' ', (text[i + 1] || '').toLowerCase()] : [c.toLowerCase()];
    let best = null, ctx = null;
    for (const k of keys) for (const e of book.byFirst.get(k) || []) {
      const r = e.kind === 'c' ? e.text : renderWord(ctx ??= wordContext(before), e.text);
      if (best && r.length <= best.r.length) continue;
      if (!text.startsWith(r, i)) continue;
      if (e.kind === 'w' && isAlnum(text[i + r.length])) continue;
      best = { e, r };
    }
    if (best) { wire += best.e.sym; i += best.r.length; afterSymbol = best.e.kind === 'w'; continue; }
    wire += isReserved(c) ? ESC + c : c;
    afterSymbol = false;
    i++;
  }
  return wire;
}

const encodeCell = (s, book) => encodeSpan(s, book).replace(/¦.|\|/gs, (m) => (m === '|' ? ESC + '|' : m));
function packTable(type, head, rows, book) {
  if ([head, ...rows].flat().some((c) => c.includes('\n'))) return null;
  const line = (r) => r.map((c) => encodeCell(c, book)).join('|');
  if (rows.some((r) => line(r) === '')) return null;
  return `▲${type} ${line(head)}\n${rows.map(line).join('\n')}\n▲`;
}
function packJson(src, book) {
  const rows = [];
  let head = null;
  for (const obj of src.slice(6, -6).split('\n  },\n  {\n')) {
    const keys = [], row = [];
    for (const line of obj.split('\n')) {
      const m = /^ {4}("(?:[^"\\]|\\.)*"): (.*?),?$/.exec(line);
      if (!m) return null;
      let v = m[2];
      try {
        keys.push(JSON.parse(m[1]));
        if (v[0] === '"') { v = JSON.parse(v); if (NUMLIKE.test(v) || v[0] === '"') v = JSON.stringify(v); }
        else if (!NUMLIKE.test(v)) return null;
      } catch { return null; }
      row.push(v);
    }
    head ??= keys;
    if (keys.join('\0') !== head.join('\0')) return null;
    rows.push(row);
  }
  return packTable('json', head, rows, book); // encode() verifies the result decodes exactly
}
function packMd(src, book) {
  const rows = src.split('\n').map((l) => l.slice(2, -2).split(' | '));
  const [head, , ...body] = rows;
  if (!body.length || body.some((r) => r.length !== head.length) || renderMd(head, body) !== src) return null;
  return packTable('md', head, body, book);
}

/** Encode text. Guaranteed: decode(encode(t)).text === t. */
export function encode(text, book) {
  const re = /^\[\n  \{\n[^]*?\n\](?=\n|$)|^\| .* \|\n\|-[-|]*\|(?:\n\| .* \|)+$/gm;
  let wire = '', at = 0;
  for (const m of text.matchAll(re)) {
    const packed = m[0][0] === '[' ? packJson(m[0], book) : packMd(m[0], book);
    if (!packed || decode(packed, book).text !== m[0]) continue;
    wire += encodeSpan(text.slice(at, m.index), book) + packed;
    at = m.index + m[0].length;
  }
  wire += encodeSpan(text.slice(at), book);
  // Spans are encoded with local context only; fall back to plain escaping if joining changed anything.
  if (decode(wire, book).text === text) return wire;
  const whole = encodeSpan(text, book);
  return decode(whole, book).text === text ? whole : [...text].map((c) => (isReserved(c) ? ESC + c : c)).join('');
}

/** Share of the decoded letters that were readable on the wire (0..1). */
export function readable(wire, text) {
  const n = (s) => (s.match(/[A-Za-z]/g) || []).length;
  return n(text) ? Math.min(1, n(wire) / n(text)) : 0;
}

// ---------- prompt ----------
const SAMPLE = `For example, you can use a loop in order to add the numbers. It is important to note that the result depends on the input.

[
  {
    "id": 1,
    "city": "Oslo",
    "ok": true
  },
  {
    "id": 2,
    "city": "Lima",
    "ok": false
  }
]`;

export const BRIEF = 'Be as brief as possible: no introductions, no repetition, only what was asked.';

export function systemPrompt(book, { brief = false } = {}) {
  const list = [...book.bySymbol.values()];
  const show = (k) => list.filter((e) => e.kind === k).map((e) => e.sym + (k === 'c' ? JSON.stringify(e.text) : e.text)).join('\n');
  const sealed = book.mode === 'sealed';
  const rules = [
    ...(list.length ? [
      `Each symbol in the key stands for the exact text after it. Whenever that text occurs in your reply, write its symbol instead, choosing the longest match. ${sealed ? 'Always replace every listed word, even very short ones; spell out only words that are not in the key.' : 'Write everything else as normal English.'}`,
      'Word symbols add the space before them and the capital letter at the start of a sentence by themselves. Punctuation is written normally.',
      'Symbols have no meaning except the one in the key. Never use a symbol that is not in the key. If a word is not in the key exactly (another tense, plural or ending), spell it normally.',
      'Code symbols stand for exact characters, including spaces. Keep all line breaks and indentation in code.',
    ] : ['Write normal English and normal code, except for the rules below.']),
    // Left out of tables mode: it was almost never used, and the model sometimes used names it had not defined.
    ...(list.length ? ['A long string (15+ characters) you will repeat: write «a=the string» the first time and «a» each later time. Use a, b, c… as names. This is per reply.'] : []),
    'Never write a JSON array of flat objects or a Markdown table directly. Write ▲json or ▲md, a space, the column names separated by |, then one row per line with values separated by |, then ▲ on its own line. Do not quote strings unless they look like a number.',
    'To write ¦ « » ▲ or any Chinese or Korean character literally, put ¦ before each one.',
    'Copy placeholders such as ⟨P1⟩ exactly.',
  ];
  return `You are a helpful assistant. This chat is written in SYG, a compact code. User messages arrive in SYG and a program decodes your replies, so write every reply entirely in SYG. Think of the normal English reply you would give, and write it with the substitutions below. Never mention SYG${list.length ? ', and never output the key' : ''}.${brief ? ' ' + BRIEF : ''}

RULES
${rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}
${list.length ? `\nWORD KEY\n${show('w')}\n\nCODE KEY\n${show('c')}\n` : ''}
EXAMPLE
Normal:
${SAMPLE}
SYG:
${encode(SAMPLE, book)}`;
}
