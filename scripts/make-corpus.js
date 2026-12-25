// Collects DeepSeek's own plain answers, used as unbiased copy-test texts.
import { writeFileSync } from 'node:fs';
import { chat } from './api.js';
import { count } from './tok.js';
const P = {
  prose: ['Explain why the sky is blue, in about 150 words.', 'What are the pros and cons of remote work? About 180 words.', 'How does a bill become law in a parliamentary democracy? About 150 words.', 'Explain how vaccines work to a curious teenager, about 150 words.'],
  code: ['Write a JavaScript LRU cache class with get and set. Code block only.', 'Write a Python function that merges overlapping intervals, with a docstring. Code block only.', 'Write an Express.js router with CRUD endpoints for a "customer" resource kept in memory. Code block only.', 'Write a Python class for a simple bank account with deposit, withdraw and transfer. Code block only.'],
  data: ['Give 8 European countries as a JSON array of flat objects with country, capital, populationMillions, currency, inEU. Output only the raw JSON, 2-space indented, no code fence.', 'Give 10 fictional product orders as a JSON array of flat objects with orderId, customerName, product, quantity, unitPrice, shipped. Output only the raw JSON, 2-space indented, no code fence.', 'Compare 8 programming languages in a Markdown table with columns Language, Typing, First released, Main use. Output only the table.', 'List the 8 planets in a Markdown table with columns Planet, Diameter (km), Moons, Type. Output only the table.'],
};
const jobs = Object.entries(P).flatMap(([type, ps]) => ps.map((prompt) => ({ type, prompt })));
const out = await Promise.all(jobs.map(async (j) => {
  const r = await chat([{ role: 'user', content: j.prompt }]);
  // Table separators are normalised to the one style the codec writes.
  const text = r.text.trim().replace(/^\|[-| ]+\|$/gm, (l) => `|${'---|'.repeat(l.split('|').length - 2)}`);
  return { ...j, text, tokens: count(text), usage: r.usage, reasoning: r.reasoning };
}));
writeFileSync(new URL('../bench/corpus.json', import.meta.url), JSON.stringify(out, null, 2));
