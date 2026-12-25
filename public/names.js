// SYG names: long, repeated or private names travel as one-token symbols. No dependencies; runs in browsers and Node.
//
// Wire format
//   symbol      one Korean (Hangul) character standing for one exact name
//   ¦x          literal character x
//   Two or more Hangul characters in a row, at least one of them not a symbol in use, are ordinary Korean text.
// Symbols are introduced to the AI at the start of a user message:
//   «names
//   가=getLowStockProducts        a learned name: the AI is told what it stands for
//   나: private name              a private name: the AI is never told
//   »
import { rng, BRIEF } from './codec.js';
import { PRIVATE, find, privateParts } from './detect.js';

export const ESC = '¦';
const W = '[\\p{L}\\p{N}_$]', LOOSE = '[\\p{L}\\p{N}]';
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const bounded = (s, cls) => (new RegExp(`^${cls}`, 'u').test(s) ? `(?<!${cls})` : '') + reEsc(s) + (new RegExp(`${cls}$`, 'u').test(s) ? `(?!${cls})` : '');
/** Patterns that find any of these values as whole words. Values that need the same boundaries share one pattern, which stays fast with hundreds of values. */
const anyOf = (list, flags) => {
  const groups = new Map(), edge = (re, n) => re.test(n);
  for (const n of [...list].sort((a, b) => b.length - a.length)) { const k = [edge(/^[\p{L}\p{N}]/u, n) ? `(?<!${LOOSE})` : '', edge(/[\p{L}\p{N}]$/u, n) ? `(?!${LOOSE})` : ''].join('|'); groups.set(k, [...(groups.get(k) || []), reEsc(n)]); }
  return [...groups].map(([k, ns]) => { const [before, after] = k.split('|'); return new RegExp(`${before}(?:${ns.join('|')})${after}`, flags); });
};
const byLength = (a, b) => b.length - a.length;

export class NameBook {
  constructor(alphabet, seed) {
    const pool = [...alphabet], rand = rng(String(seed));
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    this.alphabet = new Set(pool); this.pool = pool; // the seed decides which symbol each name gets
    this.entries = []; this.byName = new Map(); this.bySym = new Map(); this.terms = []; this.tokens = new Map(); this.literals = new Set();
  }
  get learned() { return this.entries.filter((e) => !e.private); }
  setTerms(terms) { this.terms = [...new Set(terms.map((t) => t.trim()).filter(Boolean))].sort(byLength); }
  add(name, { hidden = false, hint = '' } = {}) {
    let e = this.byName.get(name);
    if (e && (e.private || !hidden)) return e;
    if (e) this.#drop(e);
    const sym = this.pool.pop();
    if (!sym) return null;
    e = { sym, name, private: hidden, hint, announced: false, uses: 0 };
    this.entries.push(e); this.byName.set(name, e); this.bySym.set(sym, e);
    return e;
  }
  #drop(e) { this.entries.splice(this.entries.indexOf(e), 1); this.byName.delete(e.name); this.bySym.delete(e.sym); }
  /** Does this text contain a private value or a listed word in full? */
  exposes(text) {
    const known = this.entries.filter((e) => e.private).map((e) => e.name), plain = text.replace(/^«names$|^(.): private [\w ]+$/gmu, (m, sym) => (!sym || this.bySym.has(sym) ? '' : m)); // SYG's own words do not count
    return [...anyOf(known, 'u'), ...anyOf(this.terms, 'iu')].some((re) => re.test(plain));
  }
  /** A learned name that turns out to hold a private word must not be announced again. */
  forgetExposed() { for (const e of this.learned) if (this.exposes(e.name)) this.#drop(e); }
  /** A character that appears as ordinary text can never become a symbol later. */
  noteLiteral(text) { for (const ch of text) if (this.alphabet.has(ch)) { this.literals.add(ch); const i = this.pool.indexOf(ch); if (i >= 0) this.pool.splice(i, 1); } }

  #split(parts, rule, pick) {
    return parts.flatMap((p) => {
      if (p.e) return [p];
      const out = []; let at = 0;
      for (const [i, v] of find(p.s, rule)) { const e = pick(v); if (!e) continue; out.push({ s: p.s.slice(at, i) }, { e }); at = i + v.length; }
      out.push({ s: p.s.slice(at) });
      return out;
    });
  }
  parts(text, { auto = true, names = true } = {}) {
    const hide = (hint) => (v) => { const e = this.add(v, { hidden: true, hint }); if (!e) throw new Error('There are more private values here than SYG can hide in one chat (260). Nothing was sent. Start a new chat or paste a shorter text.'); return e; };
    const known = this.entries.filter((e) => e.private).map((e) => e.name), rules = auto ? [...PRIVATE] : [];
    for (const re of anyOf(known, 'gu')) rules.push([re, 'name']);
    for (const re of anyOf(this.terms, 'giu')) rules.push([re, 'name']);
    let parts = [], at = 0;
    for (const [i, j, hint] of privateParts(text, rules)) { parts.push({ s: text.slice(at, i) }, { e: hide(hint)(text.slice(i, j)) }); at = j; }
    parts.push({ s: text.slice(at) });
    const list = names ? this.learned.map((e) => e.name).sort(byLength) : [];
    if (list.length) parts = this.#split(parts, [new RegExp(list.map((n) => bounded(n, W)).join('|'), 'gu')], (v) => this.byName.get(v));
    return parts.filter((p) => p.e || p.s);
  }
  /** Text with private values swapped for their symbols and nothing else changed. Used to learn names safely. */
  hide(text, auto = true) { return this.parts(text, { auto, names: false }).map((p) => (p.e ? p.e.sym : p.s)).join(''); }

  /** An AI sometimes puts the escape mark before a symbol. Unless the chat really uses that letter as text, it means the name. */
  tidy(wire) { return wire.replace(/¦(.)/gsu, (m, ch) => (this.bySym.has(ch) && !this.literals.has(ch) ? ch : m)); }
  /** Guaranteed: decode(encode(t)).text === t. With auto off, only private values already known are hidden. */
  encode(text, { auto = true, names = true } = {}) {
    this.noteLiteral(text);
    const parts = this.parts(text, { auto, names });
    return parts.map((p, k) => (p.e ? p.e.sym : this.#escape(p.s, !!parts[k - 1]?.e, !!parts[k + 1]?.e))).join('');
  }
  #escape(s, symBefore, symAfter) {
    let out = '';
    for (let i = 0; i < s.length;) {
      const c = s[i];
      if (c === ESC) { out += ESC + ESC; i++; continue; }
      if (!this.alphabet.has(c)) { out += c; i++; continue; }
      let j = i; while (j < s.length && this.alphabet.has(s[j])) j++;
      const run = [...s.slice(i, j)], touches = (i === 0 && symBefore) || (j === s.length && symAfter);
      const bare = run.length >= 2 && !touches && run.some((ch) => !this.bySym.has(ch));
      out += bare ? run.join('') : run.map((ch) => ESC + ch).join('');
      i = j;
    }
    return out;
  }
  /** With final=false, an unfinished ending is held back, so the result is always a prefix of the finished text. */
  decode(wire, { final = true } = {}) {
    let out = ''; const issues = [], used = [];
    for (let i = 0; i < wire.length; i++) {
      const c = wire[i];
      if (c === ESC) {
        if (i === wire.length - 1) { if (final) { issues.push({ start: out.length, end: out.length + 1, why: 'unfinished escape' }); out += c; } break; }
        out += wire[++i];
      } else if (this.alphabet.has(c)) {
        let j = i; while (j < wire.length && this.alphabet.has(wire[j])) j++;
        if (j === wire.length && !final) break; // the run may still grow
        const run = [...wire.slice(i, j)];
        if (run.length >= 2 && run.some((ch) => !this.bySym.has(ch))) out += run.join('');
        else for (const ch of run) {
          const e = this.bySym.get(ch);
          if (e) { out += e.name; used.push(e); } else { issues.push({ start: out.length, end: out.length + 1, why: 'unknown symbol' }); out += ch; }
        }
        i = j - 1;
      } else {
        if (i === wire.length - 1 && !final && c >= '\ud800' && c <= '\udbff') break; // half an emoji
        out += c;
      }
    }
    return { text: out, issues, used };
  }
  static block(entries) { return entries.length ? `«names\n${entries.map((e) => (e.private ? `${e.sym}: private ${e.hint}` : `${e.sym}=${e.name}`)).join('\n')}\n»\n` : ''; }
}

export const systemPrompt = ({ brief = false } = {}) => `You are a helpful assistant.${brief ? ' ' + BRIEF : ''}

To save space, some names in this chat are written as one symbol each. A program swaps the names back in afterwards.
1. A «names» block introduces symbols, one per line. A line "symbol=name" says which name a symbol stands for. A line "symbol: private name" introduces a symbol for a name you are not told.
2. Every time you would write one of these names, write its symbol instead, in sentences and in code alike, and never spell out a name that has a symbol.
3. A symbol is only a shorter spelling of the name. It is not a variable or a value. Everything around it stays as it would be with the full name: an import path keeps its quotes, a property keeps the object and the dot in front of it, a function keeps its brackets.
4. Use only symbols you were given, and never write a «names» block yourself. Do not mention the symbols or these rules.
5. To write a Korean character or ¦ as an ordinary character, put ¦ before it.`;

// ---------- learning names from the chat ----------
const L = '\\p{Script=Latin}', C = `[${L}\\p{N}_$]`;
const WORD = new RegExp(`(?<!${W})[@#]?${C}+(?:[-./:\\\\@]${C}+)*(?!${W})`, 'gu');
const CAP = `(?=[${L}])\\p{Lu}[${L}\\p{N}'’]*`;
const PHRASE = new RegExp(`(?<!${W})${CAP}(?:(?: (?:of|the|in|de|la|van|von)){0,2} ${CAP}){1,5}(?!${W})`, 'gu');
const usable = (n) => n.length >= 4 && new RegExp(`[${L}]`, 'u').test(n) && new RegExp(`${C}$`, 'u').test(n);

/** Name-like strings in the texts, with how often each occurs as a whole word. */
export function candidates(texts) {
  const set = new Set();
  for (const t of texts) {
    for (const m of t.matchAll(WORD)) { set.add(m[0]); if (/[.:]/.test(m[0])) for (const piece of m[0].split(/[.:]/)) set.add(piece); }
    for (const m of t.matchAll(PHRASE)) set.add(m[0]);
  }
  const found = new Map();
  for (const n of set) {
    if (!usable(n)) continue;
    const re = new RegExp(bounded(n, W), 'gu');
    found.set(n, texts.reduce((a, t) => a + (t.match(re) || []).length, 0));
  }
  return found;
}
const guess = (texts) => texts.map((t) => Math.ceil(t.trim().split(/(?=[A-Z])|[^A-Za-z]+/).filter(Boolean).length + (t.match(/[^A-Za-z ]/g) || []).length / 2));

/**
 * Give symbols to names worth having. Each use must save 2+ tokens. A name gets its symbol at first sight when the
 * newest user message shows what it is: a path or package (/ @ . - :), a capitalised phrase, or a function followed
 * by "(". A bare word such as a property name waits until it has been used twice, so the AI has seen it in use first:
 * in tests, a property that was a symbol from the start sometimes lost its "object." prefix in code. count(texts) returns token counts, or null.
 */
const DATA_LINE = /^\s*["{[|]|[0-9a-f]{16}|[0-9a-f]{8}-[0-9a-f]{4}-|\d\d:\d\d:\d\d|^[^()]*([,;\t][^(),;\t]+){3}$/i;
/** Pasted JSON, tables, CSV or logs. The AI looks things up in these much better with every name in full, so only private values are swapped. */
export const isData = (text) => text.split('\n').filter((l) => DATA_LINE.test(l)).length >= 3;
export async function learn(book, all, count, { perTurn = 10, max = 48 } = {}) {
  const data = all.filter((m) => m.role === 'user' && isData(m.text)), messages = all.map((m) => (data.includes(m) ? { ...m, text: '' } : m));
  const masked = messages.map((m) => book.hide(m.text, m.role === 'user'));
  const found = candidates(masked), last = messages.at(-1)?.role === 'user' ? masked.at(-1) : '', newest = candidates([last]);
  const clear = (n) => newest.has(n) && (/[ /@.:\\#]/.test(n) || (n.includes('-') && /[A-Za-z]\d|\p{Ll}\p{Lu}/u.test(n)) || // better-sqlite3, but not state-of-the-art or 7-year-old
     new RegExp(bounded(n, W) + '\\(', 'u').test(last));
  const fresh = [...found.keys()].filter((n) => !book.tokens.has(n)), spaced = fresh.map((n) => ' ' + n);
  const counts = (fresh.length && (await count(spaced))) || guess(spaced);
  fresh.forEach((n, i) => book.tokens.set(n, counts[i]));
  const ranked = [...found].filter(([n]) => !book.byName.has(n)).map(([name, uses]) => ({ name, uses, saves: book.tokens.get(name) - 1 }))
    .filter((c) => c.saves >= 2 && !data.some((m) => m.text.includes(c.name)) && (c.uses >= 2 || clear(c.name)))
    .sort((a, b) => b.saves * b.uses - a.saves * a.uses || b.name.length - a.name.length);
  const added = [];
  for (const c of ranked) {
    if (added.length >= perTurn || book.learned.length >= max) break;
    if (book.learned.some((e) => e.name.includes(c.name) || c.name.includes(e.name))) continue;
    const e = book.add(c.name);
    if (!e) break;
    e.saves = c.saves; added.push(e);
  }
  return added;
}

// ---------- a whole conversation ----------
export class NameSession {
  constructor({ alphabet, seed, count, brief = false, recompressEvery = 0 }) {
    Object.assign(this, { book: new NameBook(alphabet, seed), count, recompressEvery, rules: systemPrompt({ brief }), bare: `You are a helpful assistant.${brief ? ' ' + BRIEF : ''}`, plain: [], wire: [], turns: 0, recompressions: 0 });
  }
  /** The rules are sent only once a name has a symbol. Until then the chat is an ordinary one and costs the same. */
  get ruled() { return this.book.entries.length > 0; }
  get system() { return this.ruled ? this.rules : this.bare; }
  decode(wire, opts) { return this.ruled ? this.book.decode(this.book.tidy(wire), opts) : { text: wire, issues: [], used: [] }; }
  /** Build the request for a new user message. Call commit() once the reply has arrived. */
  async prepare(text, terms = []) {
    this.book.setTerms(terms);
    this.book.hide(text); // finds the private values in the new message first
    this.book.forgetExposed();
    const learned = await learn(this.book, [...this.plain, { role: 'user', text }], this.count);
    // A word marked private only now may still stand in earlier messages, which are sent again every time. Then they are rewritten.
    const late = this.wire.some((m) => this.book.exposes(m.content)), due = !!this.recompressEvery && this.turns > 0 && this.turns % this.recompressEvery === 0;
    const recompressed = (late || due) && this.recompress();
    const coded = this.book.encode(text, { names: !isData(text) }), body = this.ruled ? coded : text; // encode() may itself find a private value
    const pending = this.book.entries.filter((e) => !e.announced), content = NameBook.block(pending) + body;
    if ([...this.wire, { content }].some((m) => this.book.exposes(m.content))) throw new Error('SYG stopped this message, because a private word was still in it. Nothing was sent.');
    return { text, body, content, pending, learned, recompressed, late, ruled: this.ruled, messages: [{ role: 'system', content: this.system }, ...this.wire, { role: 'user', content }] };
  }
  commit(prep, reply) {
    for (const e of prep.pending) e.announced = true;
    const d = this.decode(reply);
    for (const e of d.used) e.uses++;
    this.book.noteLiteral(d.text);
    this.wire.push({ role: 'user', content: prep.content }, { role: 'assistant', content: reply });
    this.plain.push({ role: 'user', text: prep.text }, { role: 'assistant', text: d.text });
    this.turns++;
    return d;
  }
  /** Rewrite the stored history with every name known so far, and list all symbols once at the top. */
  recompress() {
    if (!this.plain.length || !this.ruled) return false;
    this.wire = this.plain.map((m) => ({ role: m.role, content: this.book.encode(m.text, { auto: m.role === 'user', names: m.role !== 'user' || !isData(m.text) }) }));
    this.wire[0].content = NameBook.block(this.book.entries) + this.wire[0].content;
    for (const e of this.book.entries) e.announced = true;
    this.recompressions++;
    return true;
  }
}
