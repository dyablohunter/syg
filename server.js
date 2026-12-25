// Local proxy: keeps the DeepSeek key out of the browser. Listens on this machine only; logs no messages.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { apiKey, PRICES } from './scripts/api.js';

const PORT = +(process.env.PORT || 3000), key = apiKey();
// Exact token counts need DeepSeek's tokenizer (see README). Without it the page simply leaves those numbers out.
const count = await import('./scripts/tok.js').then((m) => m.count, () => null);
const JS = 'text/javascript; charset=utf-8', JSON_ = 'application/json; charset=utf-8';
const FILES = { // explicit list, so nothing else (such as .env) can be served
  '/': ['public/index.html', 'text/html; charset=utf-8'], '/app.js': ['public/app.js', JS], '/codec.js': ['public/codec.js', JS], '/vault.js': ['public/vault.js', JS], '/names.js': ['public/names.js', JS], '/detect.js': ['public/detect.js', JS], '/markdown.js': ['public/markdown.js', JS], '/style.css': ['public/style.css', 'text/css; charset=utf-8'],
  '/codebook.json': ['public/codebook.json', JSON_], '/names-summary.json': ['bench/names-summary.json', JSON_], '/privacy-summary.json': ['bench/privacy-summary.json', JSON_], '/cases.json': ['bench/cases.json', JSON_],
};
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

createServer(async (req, res) => {
  const fail = (code, msg) => { if (!res.headersSent) res.writeHead(code, { 'content-type': JSON_ }); res.end(JSON.stringify({ error: msg })); };
  try {
    // Other websites must not be able to spend the key through this server.
    if (!HOSTS.has(req.headers.host) || (req.headers.origin && !HOSTS.has(req.headers.origin.replace(/^http:\/\//, '')))) return fail(403, 'forbidden');
    const path = req.url.split('?')[0];
    if (path === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (req.method === 'GET' && path === '/prices') { res.writeHead(200, { 'content-type': JSON_ }); return res.end(JSON.stringify(PRICES)); }
    if (req.method === 'GET' && Object.hasOwn(FILES, path)) {
      const [file, type] = FILES[path];
      const body = await readFile(new URL(file, import.meta.url)).catch(() => null);
      if (!body) return fail(404, 'not found');
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'" });
      return res.end(body);
    }
    if (req.method !== 'POST' || !['/chat', '/count'].includes(path)) return fail(404, 'not found');
    if (!req.headers['content-type']?.startsWith('application/json')) return fail(415, 'JSON only');
    let raw = '';
    for await (const c of req.setEncoding('utf8')) if ((raw += c).length > 4e6) return fail(413, 'too large');
    let q; try { q = JSON.parse(raw); } catch { return fail(400, 'invalid JSON'); }
    if (path === '/count') {
      if (!Array.isArray(q.texts) || q.texts.some((t) => typeof t !== 'string')) return fail(400, 'invalid request');
      res.writeHead(200, { 'content-type': JSON_ });
      return res.end(JSON.stringify({ counts: count && q.texts.map(count) }));
    }
    if (!Object.hasOwn(PRICES, q.model) || !Array.isArray(q.messages)) return fail(400, 'invalid request');
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    const up = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST', signal: stop.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: q.model, messages: q.messages, temperature: 0, max_tokens: 8000, thinking: { type: 'disabled' }, stream: true, stream_options: { include_usage: true } }),
    });
    if (!up.ok) return fail(502, `DeepSeek answered ${up.status}: ${(await up.text()).slice(0, 300)}`);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    await pipeline(Readable.fromWeb(up.body), res);
  } catch (e) { if (!res.destroyed) fail(500, e.name === 'AbortError' ? 'cancelled' : 'proxy error'); }
}).listen(PORT, '127.0.0.1', () => console.log(`SYG on http://127.0.0.1:${PORT}`));
