// Small Markdown reader. parse() returns plain data; render() builds DOM nodes using text only, so AI output can never inject HTML.
const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const isRow = (l) => /^\s*\|.*\|\s*$/.test(l ?? '');
const isRule = (l) => /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/.test(l ?? '');
const ITEM = /^(\s*)(?:[-*+]|(\d+)[.)])\s+(.*)$/;

export function parse(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if (!l.trim()) continue;
    if ((m = /^(\s*)```\s*(\S*)/.exec(l))) {
      const body = [];
      while (++i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i].startsWith(m[1]) ? lines[i].slice(m[1].length) : lines[i]);
      out.push({ t: 'code', lang: m[2], text: body.join('\n') });
    } else if (/^[[{]\s*$/.test(l)) { // bare JSON
      const close = l[0] === '[' ? /^\]\s*$/ : /^\}\s*$/, body = [l];
      while (i + 1 < lines.length && !close.test(body.at(-1))) body.push(lines[++i]);
      out.push({ t: 'code', lang: 'json', text: body.join('\n') });
    } else if (isRow(l) && isRule(lines[i + 1])) {
      const head = cells(l), rows = [];
      for (i++; isRow(lines[i + 1]); i++) rows.push(cells(lines[i + 1]));
      out.push({ t: 'table', head, rows });
    } else if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) out.push({ t: 'h', text: m[2] });
    else if (/^\s*(?:-{3,}|\*{3,})\s*$/.test(l)) out.push({ t: 'hr' });
    else if ((m = ITEM.exec(l))) out.push({ t: 'li', depth: Math.min(3, Math.floor(m[1].length / 2)), mark: m[2] ? m[2] + '.' : '•', text: m[3] });
    else {
      const body = [l.replace(/^\s*>\s?/, '')];
      while (lines[i + 1]?.trim() && !/^\s*(?:```|#{1,6}\s|\||[[{]\s*$)/.test(lines[i + 1]) && !ITEM.test(lines[i + 1])) body.push(lines[++i].replace(/^\s*>\s?/, ''));
      out.push({ t: 'p', text: body.join('\n') });
    }
  }
  return out;
}

export function inline(text) {
  const out = []; let at = 0;
  for (const m of text.matchAll(/`([^`]+)`|\*\*(\S(?:[^*]*\S)?)\*\*|(?<![\w*])\*(\S(?:[^*]*\S)?)\*(?![\w*])/g)) {
    if (m.index > at) out.push({ t: 'text', text: text.slice(at, m.index) });
    out.push(m[1] ? { t: 'code', text: m[1] } : m[2] ? { t: 'strong', text: m[2] } : { t: 'em', text: m[3] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ t: 'text', text: text.slice(at) });
  return out;
}

export function render(text) {
  const make = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
  const fill = (e, s) => { e.append(...inline(s).map((p) => { if (p.t === 'text') return p.text; const n = make(p.t); n.textContent = p.text; return n; })); return e; };
  const box = document.createDocumentFragment();
  for (const b of parse(text)) {
    if (b.t === 'code') { const p = make('pre', 'code'); p.tabIndex = 0; p.textContent = b.text; box.append(p); }
    else if (b.t === 'table') {
      const wrap = make('div', 'scroll'), t = make('table'), row = (cs, tag) => { const r = make('tr'); r.append(...cs.map((c) => fill(make(tag), c))); return r; };
      const head = make('thead'), body = make('tbody'); head.append(row(b.head, 'th')); body.append(...b.rows.map((r) => row(r, 'td'))); t.append(head, body); wrap.append(t); box.append(wrap);
    } else if (b.t === 'li') { const d = make('div', 'li'); d.style.setProperty('--depth', b.depth); const k = make('span', 'mark'); k.textContent = b.mark; d.append(k, fill(make('span'), b.text)); box.append(d); }
    else if (b.t === 'hr') box.append(make('hr'));
    else box.append(fill(make('p', b.t === 'h' ? 'h' : ''), b.text));
  }
  return box;
}
