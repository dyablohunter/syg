import { BRIEF } from './codec.js';
import { Vault } from './vault.js';
import { NameBook, NameSession } from './names.js';
import { maybeNames } from './detect.js';
import { render } from './markdown.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k != null)); return e; };
const button = (text, cls, onclick) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = onclick; return b; };
const getJson = async (u) => { const r = await fetch(u); return r.ok ? r.json() : null; };
const [codebook, prices, cases, nameResults, privacy] = await Promise.all(['/codebook.json', '/prices', '/cases.json', '/names-summary.json', '/privacy-summary.json'].map(getJson));

// ---------- numbers ----------
const int = (n) => Math.round(n).toLocaleString('en');
const tokens = (n) => `${int(n)} ${Math.round(n) === 1 ? 'token' : 'tokens'}`;
const cents = (usd) => (usd * 100).toLocaleString('en', { minimumSignificantDigits: 2, maximumSignificantDigits: 2 }) + '¢';
const secs = (ms) => (ms / 1000).toFixed(1) + ' s';
const pct = (now, before) => Math.round((1 - now / before) * 100);
const sum = (list, key) => list.reduce((a, r) => a + r[key], 0);
/** Exact token counts from the local server, or null when the tokenizer is not installed. */
async function count(...texts) {
  try { const r = await fetch('/count', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texts }) }); return r.ok ? (await r.json()).counts : null; } catch { return null; }
}

// ---------- talking to the AI ----------
const seed = () => [...crypto.getRandomValues(new Uint32Array(4))].map((n) => n.toString(36)).join('');
const privateWords = () => $('terms').value.split(',');
const newSession = (brief) => new NameSession({ alphabet: codebook.alphabets.names, seed: seed(), count: (texts) => count(...texts), brief });
const plainRules = (brief) => 'You are a helpful assistant.' + (brief ? ' ' + BRIEF : '');
async function call(messages, { onText, signal } = {}) {
  const model = $('model').value, t0 = performance.now();
  const res = await fetch('/chat', { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, messages }) });
  if (!res.ok) throw new Error((await res.json()).error);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '', text = '', usage = null, finish = null;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += value; const lines = buf.split('\n'); buf = lines.pop();
    for (const l of lines) {
      if (!l.startsWith('data: ') || l.startsWith('data: [DONE]')) continue;
      const j = JSON.parse(l.slice(6)), c = j.choices?.[0];
      if (c?.delta?.content) { text += c.delta.content; onText?.(text); }
      if (c?.finish_reason) finish = c.finish_reason;
      if (j.usage) usage = j.usage;
    }
  }
  if (!finish || !usage) throw new Error('The answer was cut off. Please try again.');
  const hit = usage.prompt_cache_hit_tokens, miss = usage.prompt_cache_miss_tokens, out = usage.completion_tokens, p = prices[model];
  return { text, finish, input: hit + miss, out, ms: performance.now() - t0, usd: (hit * p.hit + miss * p.miss + out * p.out) / 1e6 };
}
const explain = (e) => (e instanceof TypeError ? 'This page cannot reach the SYG server. Start it with "node server.js", then try again.' : e.message);

// ---------- showing messages ----------
function showAnswer(box, d, restore = (s) => s) {
  if (!d.issues.length) return box.replaceChildren(render(restore(d.text)));
  const pre = el('pre'); let at = 0; // parts that cannot be turned back are marked, never guessed
  for (const i of d.issues) { pre.append(restore(d.text.slice(at, i.start)), el('mark', '', d.text.slice(i.start, i.end) || '⚠')); at = i.end; }
  pre.append(restore(d.text.slice(at)));
  box.replaceChildren(el('p', 'err', 'Some symbols could not be turned back. They are underlined in red.'), pre);
}
function secret(label, wire) {
  const box = el('div', 'secret', el('pre', '', wire)); box.hidden = true;
  const b = button(label, 'link', () => { box.hidden = !box.hidden; b.setAttribute('aria-expanded', !box.hidden); }); b.setAttribute('aria-expanded', false);
  return [b, box];
}
const stat = (label, value) => el('span', '', label + ' ', el('b', '', value));
const several = (n, one, many) => `${int(n)} ${n === 1 ? one : many}`;
function table(head, rows) {
  const line = (cells, tag) => el('tr', '', ...cells.map((c) => el(tag, '', c)));
  return el('table', '', el('thead', '', line(head, 'th')), el('tbody', '', ...rows.map((r) => line(r, 'td'))));
}

// ---------- chat ----------
let chat, busy = null;
function newChat() {
  busy?.abort();
  chat = { session: newSession($('brief').checked), n: 0, out: 0, plain: 0, usd: 0, known: true };
  $('log').replaceChildren(); $('start').hidden = false; $('totals').hidden = true; $('names').hidden = true;
}
function showTotals() {
  const c = chat, item = (v, k) => el('div', '', el('b', '', v), k), names = c.session.book.entries, hidden = names.filter((e) => e.private).length;
  $('totals').hidden = !c.n;
  $('totals').replaceChildren(item(int(hidden), hidden === 1 ? 'private word hidden' : 'private words hidden'), item(int(c.n), c.n === 1 ? 'question' : 'questions'), item(int(c.out), 'tokens in answers'), ...(c.known ? [item(int(Math.max(0, c.plain - c.out)), 'answer tokens saved')] : []), item(cents(c.usd), 'total cost'), button('New chat', '', newChat));
  $('names').hidden = !names.length;
  $('namesTitle').textContent = `Words turned into symbols (${names.length})`;
  $('namesTable').replaceChildren(table(['Symbol', 'Your word', 'What the AI knows', 'AI used it'], [...names].sort((a, b) => b.private - a.private).map((e) => [e.sym, e.name, e.private ? `🔒 Only “private ${e.hint}”` : 'The full name (not private)', several(e.uses, 'time', 'times')])));
}
function message(who) {
  const bubble = el('div', 'bubble'), stats = el('div', 'stats'), extra = el('div'), box = el('div', 'msg ' + (who === 'You' ? 'you' : 'ai'), el('div', 'name', who), bubble, stats, extra);
  $('log').append(box); return { box, bubble, stats, extra };
}
const follow = () => { if (innerHeight + scrollY > document.body.scrollHeight - 260) scrollTo(0, document.body.scrollHeight); };
async function send(text) {
  if (!text.trim() || busy) return;
  const c = chat, s = c.session, stop = busy = new AbortController();
  $('start').hidden = true; $('shield').open = false; $('send').textContent = 'Stop'; $('input').value = ''; check();
  const me = message('You'), ai = message('AI'); me.bubble.textContent = text; ai.bubble.textContent = 'Thinking…'; scrollTo(0, document.body.scrollHeight);
  let frame = 0, latest = '';
  const paint = () => { frame = 0; if (latest) { showAnswer(ai.bubble, s.decode(latest, { final: false })); follow(); } };
  try {
    s.recompressEvery = $('tidy').checked ? 4 : 0;
    const prep = await s.prepare(text, privateWords()), swapped = s.decode(prep.body).used;
    const hidden = swapped.filter((e) => e.private).length, short = swapped.length - hidden;
    const notes = [hidden ? stat('🔒 Private words hidden:', int(hidden)) : null, short ? stat('Long names shortened:', int(short)) : null, prep.learned.length ? stat('New names learned:', int(prep.learned.length)) : null].filter(Boolean);
    const [seeSent, sentBox] = secret('See what was sent', prep.content); me.extra.append(seeSent, sentBox);
    if (prep.recompressed) me.extra.append(el('p', 'small dim', prep.late ? 'You marked a word private that is in the earlier chat. SYG took it out of everything it sends from now on, but the AI company may already have seen it.' : 'The earlier chat was re-packed before this message.'));
    const counted = count(prep.content, s.system).then((n) => { if (n) me.stats.replaceChildren(stat('Your message:', tokens(n[0])), ...notes); else me.stats.replaceChildren(...notes); return n; });
    const r = await call(prep.messages, { signal: stop.signal, onText: (t) => { latest = t; frame ||= requestAnimationFrame(paint); } });
    cancelAnimationFrame(frame);
    const d = s.commit(prep, r.text), [n, size] = await Promise.all([counted, count(d.text)]), plain = size?.[0], saved = plain ? pct(r.out, plain) : 0;
    showAnswer(ai.bubble, d);
    if (r.finish !== 'stop') ai.bubble.append(el('p', 'err', 'The answer was too long and stopped early.'));
    ai.stats.replaceChildren(...[stat('Answer:', tokens(r.out)), saved >= 2 ? stat('With full names it would be:', tokens(plain)) : null, saved >= 2 ? stat('Saved:', saved + '%') : null,
      d.used.length ? stat('Symbols the AI wrote:', int(d.used.length)) : null, stat('Cost:', cents(r.usd)), stat('Time:', secs(r.ms)), plain && saved < 2 ? el('span', '', 'No long names in this answer') : null].filter(Boolean));
    const copy = button('Copy answer', 'link', async () => { copy.textContent = await navigator.clipboard.writeText(d.text).then(() => 'Copied', () => 'Could not copy'); setTimeout(() => { copy.textContent = 'Copy answer'; }, 1500); });
    const [see, box] = secret('See what the AI wrote', r.text); ai.extra.append(el('div', 'row', see, copy), box);
    const earlier = n ? Math.max(0, r.input - n[0] - n[1]) : 0;
    if (prep.ruled || c.n) me.stats.append(stat(!prep.ruled ? 'With the earlier chat:' : c.n ? "With SYG's rules and the earlier chat:" : "With SYG's rules:", tokens(r.input)));
    if (n && prep.ruled) sentBox.append(el('p', 'small dim', `Sent with it: SYG's rules (${tokens(n[1])})${c.n ? ` and the earlier chat (${tokens(earlier)})` : ''}. The AI remembers nothing between messages, so it needs them every time.`));
    if (!prep.ruled) sentBox.append(el('p', 'small dim', `Nothing to shorten yet, so SYG's rules were not sent.${n && c.n ? ` The earlier chat (${tokens(earlier)}) went with it, because the AI remembers nothing between messages.` : ''}`));
    c.n++; c.out += r.out; c.usd += r.usd; if (plain) c.plain += plain; else c.known = false;
  } catch (e) {
    cancelAnimationFrame(frame);
    const stopped = e.name === 'AbortError';
    ai.bubble.replaceChildren(el('p', stopped ? 'dim' : 'err', stopped ? 'You stopped this answer. It is not part of the chat.' : explain(e)));
    if (c === chat) { $('input').value ||= text; check(); }
  } finally { if (busy === stop) { busy = null; $('send').textContent = 'Send'; } if (c === chat) { showTotals(); follow(); } }
}
$('form').onsubmit = (e) => { e.preventDefault(); if (busy) busy.abort(); else send($('input').value); };
$('input').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!busy) send($('input').value); } };
$('brief').onchange = () => { newChat(); };
for (const t of ['Write a short, kind email to Maria Ionescu (maria@example.test, +40 721 555 010). Her parcel from Harborlight Logistics is late', 'Our server 203.0.113.42 refuses the password: Blue$ky42. List three things to check', 'Why is the sky blue?']) $('picks').append(button(t, '', () => { $('input').value = t; $('input').focus(); check(); }));

// ---------- the privacy check while you type ----------
function check() {
  const text = $('input').value, words = privateWords(), book = new NameBook(codebook.alphabets.names, 'check'); book.setTerms(words);
  let hidden = []; try { hidden = [...new Set(book.parts(text, { names: false }).filter((p) => p.e).map((p) => p.e.name))]; } catch { /* more than 260: send() explains it */ }
  const open = maybeNames(text).filter((v) => book.hide(v) === v && !hidden.some((h) => h.includes(v))), short = (v) => (v.length > 40 ? v.slice(0, 40) + '…' : v), few = (list) => (list.length > 8 ? [...list.slice(0, 8).map(short), `and ${list.length - 8} more`] : list.map(short));
  $('check').hidden = !hidden.length && !open.length;
  $('check').replaceChildren(...[hidden.length ? el('div', '', el('b', '', '🔒 Will be hidden:'), ...few(hidden).map((v) => el('span', 'chip', v))) : null,
    open.length ? el('div', '', el('b', '', '👀 The AI will see. Tap to hide:'), ...open.slice(0, 8).map((v) => { const b = button(v, 'chip', () => { $('terms').value = [...words.map((x) => x.trim()).filter(Boolean), v].join(', '); saveTerms(); $('input').focus(); }); b.setAttribute('aria-label', 'Hide ' + v); return b; })) : null].filter(Boolean));
  const n = new Set(words.map((x) => x.trim()).filter(Boolean)).size; $('shieldTitle').textContent = `🔒 My private words${n ? ` (${n})` : ''}`;
}
// The list stays in this browser, so nobody has to remember to type it again before chatting.
function saveTerms() { try { if ($('terms').value.trim()) localStorage.setItem('syg-private', $('terms').value); else localStorage.removeItem('syg-private'); } catch { /* storage is off: the list lasts until reload */ } check(); }
try { $('terms').value = localStorage.getItem('syg-private') || ''; } catch { /* storage is off */ }
$('terms').oninput = saveTerms; $('input').oninput = check;

// ---------- benchmarks: your own prompt ----------
function bars(normal, syg, format) {
  const max = Math.max(normal, syg) || 1;
  return el('div', 'bars', ...[['normal', 'Normal', normal], ['syg', 'SYG', syg]].map(([cls, name, v]) => {
    const fill = el('span', 'fill'); fill.style.setProperty('--v', v / max);
    const b = el('div', 'bar ' + cls, name, el('span', 'track', fill, el('b', '', format(v)))); b.title = `${name}: ${format(v)}`; return b;
  }));
}
/** The result of any test, always laid out the same way: one sentence, then the same answers with full names and as sent, then the cost. */
function result({ plain, sent, normalUsd, sygUsd, costNote, none }) {
  const smaller = pct(sent, plain), cheaper = pct(sygUsd, normalUsd);
  const size = smaller >= 1 ? `SYG made the answer ${smaller}% smaller` : 'SYG did not make the answer smaller', price = cheaper >= 1 ? `${cheaper}% cheaper` : cheaper <= -1 ? `${-cheaper}% more expensive` : 'the same price';
  return [el('p', 'verdict', none ? 'Nothing to shorten here, so SYG changed nothing.' : `${size}${smaller >= 1 === cheaper >= 1 ? ', and' : ', but'} the whole test was ${price}.`),
    !none && cheaper <= -1 ? el('p', '', 'SYG has to send its rules too. In a short test they can cost more than the symbols save.') : null,
    none ? null : el('div', 'two', el('div', '', el('h3', '', 'Size of the answer'), bars(plain, sent, tokens), el('p', 'small dim', 'The same answer, with full names and with symbols.')),
      el('div', '', el('h3', '', 'Cost'), bars(normalUsd, sygUsd, cents), el('p', 'small dim', costNote)))].filter(Boolean);
}
const past = [];
function remember(name, plain, sent, normalUsd, sygUsd) {
  const smaller = Math.max(0, pct(sent, plain)), cheaper = pct(sygUsd, normalUsd);
  past.unshift([name.length > 60 ? name.slice(0, 60) + '…' : name, smaller ? `${smaller}% smaller` : 'Same size', cheaper >= 1 ? `${cheaper}% cheaper` : cheaper <= -1 ? `${-cheaper}% more expensive` : 'Same price']);
  $('past').hidden = false; $('past').style.marginTop = '24px'; $('pastTable').replaceChildren(table(['Test', 'Answer', 'Cost'], past));
}
async function testing(wait, job) {
  if ($('compare').disabled) return;
  $('compare').disabled = $('run').disabled = true; $('duel').replaceChildren(el('p', 'dim', wait));
  try { $('duel').replaceChildren(...(await job())); } catch (err) { $('duel').replaceChildren(el('p', 'err', explain(err))); } finally { $('compare').disabled = $('run').disabled = false; }
}
$('own').onsubmit = (e) => {
  e.preventDefault();
  const text = $('prompt').value.trim(); if (!text) return $('prompt').focus();
  testing('Asking the AI twice…', async () => {
    const brief = $('brief').checked, vault = new Vault(); vault.setTerms(privateWords()); // private words stay hidden in the normal question too
    const s = newSession(brief), prep = await s.prepare(text, privateWords());
    const [normal, syg] = await Promise.all([call([{ role: 'system', content: plainRules(brief) }, { role: 'user', content: vault.mask(text) }]), call(prep.messages)]);
    const d = s.commit(prep, syg.text), plain = (await count(d.text))?.[0] ?? syg.out, none = !prep.ruled;
    const normalUsd = normal.usd + (plain - normal.out) * prices[$('model').value].out / 1e6; // what SYG's answer would cost if asked and written normally
    const card = (cls, name, box, ...more) => el('div', '', el('h3', '', el('span', 'dot ' + cls), name), box, ...more), a = el('div', 'bubble'), b = el('div', 'bubble');
    showAnswer(a, { text: normal.text.replace(/(?<!⟨)\bP\d+\b/g, (m) => (vault.byToken.has(`⟨${m}⟩`) ? `⟨${m}⟩` : m)), issues: [] }, (t) => vault.unmask(t)); // the AI sometimes drops the brackets
     showAnswer(b, d);
    remember(text, plain, syg.out, none ? 1 : normalUsd, none ? 1 : syg.usd);
    return [...result({ plain, sent: syg.out, normalUsd, sygUsd: syg.usd, none, costNote: 'Question and answer together, for the same answer.' }),
      el('div', 'two', card('normal', 'Normal answer', a), card('syg', 'Answer with SYG', b, ...secret('See what the AI wrote', syg.text))),
      el('p', 'dim small', 'The AI words its answer a little differently each time. The bars compare SYG\'s answer with itself, so that does not affect them.')];
  });
};
for (const t of ['Write getLowStockProducts(products, limit) and calculateReorderQuantity(product) for my app Tidewater Inventory, then explain how getLowStockProducts and calculateReorderQuantity work together', 'Explain gravity to a 7-year-old']) $('tries').append(button(t, '', () => { $('prompt').value = t; $('prompt').focus(); }));

// ---------- benchmarks: a ready-made chat and the results so far ----------
/** A 10-question chat about a made-up software project, once normally and once with names as symbols. */
async function chatTest(progress) {
  const { turns, private: secrets } = cases.projectChat;
  const right = (t, text) => (!t.must || t.must.every((p) => new RegExp(p).test(text))) && !t.mustNot?.some((p) => new RegExp(p).test(text));
  const normal = (async () => {
    const messages = [{ role: 'system', content: plainRules(true) }], out = [];
    for (const t of turns) { messages.push({ role: 'user', content: t.q }); const r = await call(messages); messages.push({ role: 'assistant', content: r.text }); out.push({ ...r, ok: right(t, r.text) }); progress(); }
    return out;
  })();
  const s = newSession(true), syg = [];
  for (const t of turns) {
    const prep = await s.prepare(t.q, secrets), sent = JSON.stringify(prep.messages).toLowerCase(), r = await call(prep.messages), d = s.commit(prep, r.text);
    syg.push({ ...r, answer: d.text, ok: right(t, d.text), issues: d.issues.length, leaked: secrets.some((p) => sent.includes(p.toLowerCase())) }); progress();
  }
  const base = await normal, sizes = await count(...syg.map((x) => x.answer));
  syg.forEach((x, i) => { x.plain = sizes ? sizes[i] : x.out; });
  const checked = turns.filter((t) => t.must || t.mustNot).length, good = (list) => list.filter((x, i) => (turns[i].must || turns[i].mustNot) && x.ok).length;
  const names = s.book.entries, hidden = names.filter((e) => e.private).length, problems = sum(syg, 'issues'), leaks = syg.filter((x) => x.leaked).length, smallerBy = (x) => pct(x.out, x.plain);
  const each = el('details', '', el('summary', '', 'Show each question'), el('div', 'scroll', table(['Question', 'With full names', 'With symbols', 'Smaller by'], syg.map((x, i) => [turns[i].q.length > 70 ? turns[i].q.slice(0, 70) + '…' : turns[i].q, tokens(x.plain), tokens(x.out), Math.max(0, smallerBy(x)) + '%']))));
  remember('Ready-made chat of 10 questions', sum(syg, 'plain'), sum(syg, 'out'), sum(base, 'usd'), sum(syg, 'usd'));
  return [...result({ plain: sum(syg, 'plain'), sent: sum(syg, 'out'), normalUsd: sum(base, 'usd'), sygUsd: sum(syg, 'usd'), costNote: 'All 10 questions and answers, against a separate normal chat.' }),
    el('p', '', `Right answers: ${good(syg)} of ${checked} with SYG, ${good(base)} of ${checked} normally. ${leaks ? `⚠ ${several(leaks, 'message', 'messages')} contained a private name.` : `${several(hidden, 'private name was', 'private names were')} never sent.`}${problems ? ` ⚠ ${several(problems, 'symbol', 'symbols')} could not be turned back.` : ''}`), each];
}
$('run').onclick = () => { let done = 0; testing('0 of 20 answers done…', () => chatTest(() => $('duel').replaceChildren(el('p', 'dim', `${++done} of 20 answers done…`)))); };
if (nameResults) {
  const row = (chat, mode) => nameResults.table.find((r) => r.Chat === chat && r.Mode === mode), each = Object.entries(nameResults.growth.find((r) => r.Chat === 'project' && r.Mode === 'names')).filter(([k]) => /^Q\d+$/.test(k)).map(([, v]) => parseInt(v, 10));
  $('found').replaceChildren(table(['Kind of chat', 'Answers with SYG', 'Cost with SYG', 'Right answers'], [['project', 'About a project, with many long names'], ['bookshop', 'Everyday chat, few long names']].map(([chat, name]) => {
    const r = row(chat, 'names'), size = parseInt(r['Replies made smaller by'], 10), usd = parseInt(r['Versus plain'], 10);
    return [name, size >= 2 ? `${size}% smaller` : 'Same size', usd <= -3 ? `${-usd}% cheaper` : usd >= 3 ? `${usd}% more expensive` : 'About the same', r['Checks passed'] === '–' ? 'Not checked' : `${r['Checks passed']} (normal: ${row(chat, 'brief')['Checks passed']})`];
  })));
  $('foundNote').textContent = `Each line is the average of 8 chats with 10 questions. In the project chat, single answers were ${Math.min(...each)}% to ${Math.max(...each)}% smaller, depending on how many long names they contained.`;
} else $('found').textContent = 'No results yet.';

if (privacy) {
  $('caught').replaceChildren(table(['Kind of private data', 'Hidden with no help'], privacy.table.map((r) => [r.Kind, r['Hidden automatically']])));
  $('caughtNote').textContent = `Measured on ${int(privacy.texts)} texts about made-up people (${privacy.source}). SYG cannot recognise most names of people and companies by itself. Add them to your private words, or tap them while you type, and they are hidden too.`;
} else $('caught').textContent = 'No results yet.';

// ---------- tabs and settings ----------
const tabs = [$('tab-chat'), $('tab-bench')];
const openTab = (t) => { for (const x of tabs) { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; $(x.getAttribute('aria-controls')).hidden = !on; } };
for (const t of tabs) { t.onclick = () => openTab(t); t.onkeydown = (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const o = tabs[1 - tabs.indexOf(t)]; openTab(o); o.focus(); } }; }
$('gear').onclick = () => { const s = $('settings'); s.hidden = !s.hidden; $('gear').setAttribute('aria-expanded', !s.hidden); if (!s.hidden) scrollTo(0, 0); };
newChat(); check();
