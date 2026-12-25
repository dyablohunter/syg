// DeepSeek's offline tokenizer (vendor/, see README) for build and benchmark use only.
import { readFileSync } from 'node:fs';
import { Tokenizer } from '@huggingface/tokenizers';
const dir = new URL('../vendor/tok/deepseek_v4_tokenizer/', import.meta.url);
const read = (f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
const tk = new Tokenizer(read('tokenizer.json'), read('tokenizer_config.json'));
export const ids = (s) => tk.encode(s, { add_special_tokens: false }).ids;
export const count = (s) => ids(s).length;
