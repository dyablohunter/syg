// Private values: swapped for placeholders before anything leaves the browser.
import { PRIVATE, privateParts } from './detect.js';
const TOKEN = /⟨P\d+⟩/g;

export class Vault {
  constructor() { this.byValue = new Map(); this.byToken = new Map(); this.terms = []; }
  setTerms(terms) { this.terms = [...new Set(terms.map((t) => t.trim()).filter(Boolean))].sort((a, b) => b.length - a.length); }
  #put(value) {
    if (!this.byValue.has(value)) {
      const token = `⟨P${this.byValue.size + 1}⟩`;
      this.byValue.set(value, token); this.byToken.set(token, value);
    }
    return this.byValue.get(value);
  }
  /** Replace listed terms (any letter case, whole words) and detected emails, phones and URLs. */
  mask(text) {
    const esc = this.terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const rules = [[TOKEN], ...PRIVATE];
    if (esc.length) rules.push([new RegExp(`(?<![\\p{L}\\p{N}])(?:${esc.join('|')})(?![\\p{L}\\p{N}])`, 'giu')]);
    let out = '', at = 0;
    for (const [i, j] of privateParts(text, rules)) { const v = text.slice(i, j); out += text.slice(at, i) + this.#put(v); at = j; }
    return out + text.slice(at);
  }
  unmask(text) { return text.replace(TOKEN, (t) => this.byToken.get(t) ?? t); }
}
