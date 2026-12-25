// Shared DeepSeek call for the command-line tools.
import { readFileSync } from 'node:fs';
export function apiKey() {
  let env = ''; try { env = readFileSync(new URL('../.env', import.meta.url), 'utf8'); } catch { /* explained below */ }
  const m = /^DEEPSEEK_API_KEY=["']?([^"'\r\n]+)/m.exec(env);
  if (!m) { console.error('No API key found. Create a file named .env in this folder with one line:\nDEEPSEEK_API_KEY=your-key'); process.exit(1); }
  return m[1].trim();
}
// USD per 1M tokens, off-peak (api-docs.deepseek.com, read 2026-12-25). Peak hours cost double.
export const PRICES = { 'deepseek-flash': { hit: 0.003, miss: 0.15, out: 0.6 }, 'deepseek-v4-pro': { hit: 0.022, miss: 0.66, out: 1.98 } };
export const cost = (u, model) => { const p = PRICES[model]; return (u.hit * p.hit + u.miss * p.miss + u.out * p.out) / 1e6; };
export async function chat(messages, { model = 'deepseek-flash', max_tokens = 4000, thinking = false } = {}) {
  for (let n = 0; ; n++) {
    const res = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey()}` },
      body: JSON.stringify({ model, messages, max_tokens, temperature: 0, thinking: { type: thinking ? 'enabled' : 'disabled' } }),
    });
    if (res.ok) {
      const j = await res.json(), u = j.usage, c = j.choices[0];
      return { text: c.message.content, finish: c.finish_reason, reasoning: !!c.message.reasoning_content,
        usage: { hit: u.prompt_cache_hit_tokens, miss: u.prompt_cache_miss_tokens, out: u.completion_tokens, reasoning: u.completion_tokens_details?.reasoning_tokens || 0 } };
    }
    if (n >= 4 || (res.status !== 429 && res.status < 500)) throw new Error(`DeepSeek ${res.status}: ${(await res.text()).slice(0, 300)}`);
    await new Promise((r) => setTimeout(r, 1500 * 2 ** n));
  }
}
