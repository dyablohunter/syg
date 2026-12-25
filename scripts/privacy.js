// How much private data is caught before anything is sent? Free and local: no AI is called.
//   node scripts/privacy.js            measure on the test part and save bench/privacy-summary.json
//   node scripts/privacy.js train      the part to look at while changing the detectors; lists what was missed
// Data: made-up people from nvidia/Nemotron-PII (CC BY 4.0), downloaded once to vendor/pii/.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { NameBook } from '../public/names.js';
import { readJson } from './lib.js';

const split = process.argv[2] === 'train' ? 'train' : 'test', ROWS = split === 'train' ? 500 : 1000;
const at = (f) => new URL('../' + f, import.meta.url), file = at(`vendor/pii/${split}.json`);
async function load() {
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const pages = await Promise.all(Array.from({ length: ROWS / 100 }, async (_, i) => {
    const r = await fetch(`https://datasets-server.huggingface.co/rows?dataset=nvidia/Nemotron-PII&config=default&split=${split}&offset=${i * 100}&length=100`);
    if (!r.ok) throw new Error(`Dataset download failed: ${r.status}`);
    return (await r.json()).rows.map(({ row }) => ({ text: row.text, spans: row.spans }));
  }));
  mkdirSync(at('vendor/pii/'), { recursive: true }); writeFileSync(file, JSON.stringify(pages.flat()));
  return pages.flat();
}
// The dataset writes its spans as Python literals.
const reSpan = /\{'start': (\d+), 'end': (\d+), 'text': (?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"), 'label': '(\w+)'\}/g;
const KINDS = {
  'Email addresses': ['email'], 'Links': ['url'], 'Phone and fax numbers': ['phone_number', 'fax_number'], 'Card numbers': ['credit_debit_card'],
  'IP and MAC addresses': ['ipv4', 'ipv6', 'mac_address'], 'Social security and tax numbers': ['ssn', 'tax_id'],
  'Passwords, keys, PINs and security codes': ['password', 'api_key', 'pin', 'cvv', 'http_cookie'],
  'Bank, customer, medical and other ID numbers': ['account_number', 'bank_routing_number', 'swift_bic', 'customer_id', 'employee_id', 'medical_record_number', 'health_plan_beneficiary_number', 'certificate_license_number', 'biometric_identifier', 'unique_id', 'device_identifier', 'license_plate', 'vehicle_identifier'],
  'Birth dates': ['date_of_birth'], 'Street addresses': ['street_address'], "People's names": ['first_name', 'last_name'], 'Companies and user names': ['company_name', 'user_name'],
};
const kindOf = Object.fromEntries(Object.entries(KINDS).flatMap(([k, ls]) => ls.map((l) => [l, k])));
const LISTED = new Set(['first_name', 'last_name', 'company_name', 'user_name', 'street_address']);
const alphabet = readJson('public/codebook.json').alphabets.names;

/** Which characters of the text would be sent? A value counts as caught only if none of its letters or digits are. */
function sentMask(text, terms) {
  const b = new NameBook(alphabet, 'k'); b.setTerms(terms);
  const wire = b.encode(text); if (b.decode(wire).text !== text) throw new Error('round trip failed');
  const hidden = new Uint8Array(text.length); let pos = 0;
  for (const p of b.parts(text)) { const s = p.e ? p.e.name : p.s; if (p.e) hidden.fill(1, pos, pos + s.length); pos += s.length; }
  return { hidden, wire };
}
const rows = await load(), tally = {}, missed = [], extra = {}; let chars = 0, over = 0;
for (const { text, spans } of rows) {
  const list = [...spans.matchAll(reSpan)].map((m) => ({ s: +m[1], e: +m[2], label: m[3] })); if (!list.length) continue;
  const value = (x) => text.slice(x.s, x.e), auto = sentMask(text, []), told = sentMask(text, list.filter((x) => LISTED.has(x.label)).map(value));
  const caught = (m, x) => { for (let i = x.s; i < x.e; i++) if (!m.hidden[i] && /[\p{L}\p{N}]/u.test(text[i])) return false; return true; };
  for (const x of list) {
    const k = kindOf[x.label]; if (!k) continue;
    const t = tally[k] ??= { found: 0, auto: 0, told: 0 }; t.found++;
    if (caught(auto, x)) t.auto++; else missed.push([x.label, value(x), text.slice(Math.max(0, x.s - 45), x.s)]);
    if (caught(told, x)) t.told++;
  }
  // Hidden although the dataset does not mark it as personal.
  const marked = new Uint8Array(text.length); for (const x of list) marked.fill(1, x.s, x.e);
  chars += text.length; for (let i = 0; i < text.length; i++) if (auto.hidden[i] && !marked[i]) { over++; let j = i; while (j < text.length && auto.hidden[j] && !marked[j]) j++; const v = text.slice(i, j); extra[v] = (extra[v] || 0) + 1; over += j - i - 1; i = j - 1; }
}
const share = (a, b) => `${(100 * a / b).toFixed(1)}%`;
const order = Object.keys(KINDS).filter((k) => tally[k]);
const table = order.map((k) => ({ Kind: k, Values: tally[k].found, 'Hidden automatically': share(tally[k].auto, tally[k].found), 'Hidden when you list names and addresses': share(tally[k].told, tally[k].found) }));
console.table(table);
console.log('texts', rows.length, '| hidden but not personal:', share(over, chars), 'of all characters');
if (split === 'train') {
  const by = {}; for (const [l, v, before] of missed) (by[l] ??= []).push(`${before.replace(/\n/g, '⏎')}[${v}]`);
  for (const [l, vs] of Object.entries(by)) if (!LISTED.has(l)) console.log(`\n${l}: ${vs.length} missed\n  ` + vs.slice(0, +process.argv[3] || 7).join('\n  '));
  console.log('\nhidden but not marked:', Object.keys(extra).slice(0, 60).join(' | '));
} else writeFileSync(at('bench/privacy-summary.json'), JSON.stringify({ texts: rows.length, source: 'nvidia/Nemotron-PII, test part (CC BY 4.0)', overHidden: share(over, chars), table }, null, 1) + '\n');
