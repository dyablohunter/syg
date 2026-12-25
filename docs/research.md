# SYG: how it works in detail, and what was measured

The short version is in the [README](../README.md). All paid tests used DeepSeek, in English, with thinking off unless a table says otherwise. Prices are off-peak, December 2026.

## How names become symbols

- **Symbols:** 260 Korean syllables that DeepSeek's tokenizer counts as one token, with or without a space in front. A per-chat random seed decides which symbol gets which name.
- **Learning:** before each message, the browser scans the whole chat for name-like strings (identifiers, paths, package names, capitalised phrases) and counts their tokens exactly. A name gets a symbol if that saves at least 2 tokens per use and it is either used twice or is clearly a name in your newest message (it contains `/ @ . : #`, is hyphenated with a digit or capital inside, such as `better-sqlite3`, or is followed by a bracket). At most 10 new names per message, 48 per chat.
- **Pasted data stays in full:** JSON, tables, CSV and logs are sent as written, apart from private values, because the AI looks things up in them much better that way (see Research).
- **Teaching:** new symbols are listed in a small `«names»` block at the top of the message that introduces them. Earlier messages are left untouched, so DeepSeek's cache keeps working.
- **Private values:** your private words, plus everything `public/detect.js` recognises, get a symbol whose meaning is never sent. The AI is only told "private name", "private email address" and so on. Overlapping finds are joined, so a half-recognised value is hidden whole.
- **Marked private later:** if a word is already in the earlier chat when you mark it private, SYG rewrites the earlier messages before sending them again. A last check stops the message if a known private value is still in it.
- **Rules only when needed:** the rules (241 tokens) are sent only once a chat has at least one symbol. Until then the request is the same as a normal one.
- **Decoding is exact:** the same symbol always gives back the same name. A symbol the AI invents is marked, never guessed.
- **Re-packing (off by default):** every 4 questions the whole earlier chat is rewritten with every name known so far.

## Privacy test

`node scripts/privacy.js` is free and calls no AI. It downloads made-up documents from [Nemotron-PII](https://huggingface.co/datasets/nvidia/Nemotron-PII) (NVIDIA, CC BY 4.0) and checks which personal values would be sent. The detectors were tuned on 500 texts from the training part. The published numbers come from 1,000 texts of the test part, which was not used for tuning.

- A value counts as hidden only if none of its letters or digits would be sent.
- 0.1% of all characters were hidden although the dataset does not mark them as personal.
- The dataset is synthetic and in US English, so real messages and other languages can score lower.
- The group "Passwords, keys, PINs and security codes" includes website cookies.
- Listed names, companies, user names and street addresses were all hidden. That only shows that the swap works; it does not measure how many names a person would remember to list.

## Results for names (deepseek-flash, thinking off, off-peak prices, 2026-12-25)

Eight scripted 10-question chats per row. "Smaller" compares each reply with the same reply written with full names.

| Chat | Mode | Replies smaller | Symbols used where possible | Checked answers right | Cost of the chat |
|---|---|---|---|---|---|
| Software project, many long names | Normal | – | – | 80 of 80 | $0.00079 |
| Software project, many long names | Names | 15% (19% possible) | 286 of 368 | 78 of 80 | $0.00073 |
| Software project, many long names | Names, re-packed every 4 questions | 18% (19% possible) | 355 of 369 | 80 of 80 | $0.00083 |
| Bookshop, few long names | Normal | – | – | – | $0.00135 |
| Bookshop, few long names | Names | 0% | 17 of 17 | – | $0.00137 |
| Bookshop, few long names | Names, re-packed every 4 questions | 1% | 38 of 38 | – | $0.00149 |

- No symbol failed to decode and no private name was sent, in any chat.
- The saving per question in the project chat ranged from 1% to 40%.
- Both wrong answers: the AI used a package symbol as an object, which decoded to `@tanstack/react-query.useQuery(`.
- Re-packing raises symbol use but costs more than a normal chat, because rewritten history is no longer read from DeepSeek's cache.
- A single short question can cost more with symbols, because the rules are sent with it.

Limits:

- Well-known names such as `React` or `express` are already one token, so they get no symbol.
- Plain words such as property names wait until they are used twice. Given a symbol on first sight, the AI sometimes dropped the object in front of them (5 of 26 chats).
- Names that are not private are sent to DeepSeek once, in the `«names»` block. Only private values are hidden from it.
- Only whole words are matched, and only names in Latin script are learned.
- Tested on one scripted project chat in English.

## Research: does replacing names hurt the AI? (2026-12-25)

Run with `scripts/research.js`. DeepSeek only, thinking off.

**Meaning.** Functions known only by their name (`subtractSeven`), called 3 or 6 deep. The AI works out the result.

| Written as | 3 calls | 6 calls |
|---|---|---|
| Full names | 30 of 30 | 29 of 30 |
| Symbols with a list of names | 30 of 30 | 29 of 30 |
| Symbols, list of 47 names | 30 of 30 | 29 of 30 |

**Look-ups.** 12 builds with long ids, hashes, links and paths; five questions on each of 20 data sets (Pro: 8 sets).

| Written as | Right, Flash | Reply tokens, Flash | Right, Pro |
|---|---|---|---|
| Full strings | 100 of 100 | 177 | 37 of 40 |
| One symbol each | 71 of 100 (75 in an earlier run) | 32 | 33 of 40 |
| Word handles (`id-otter`) | 87 of 100 | 48 | 37 of 40 |
| Full string with its word handle beside it, AI writes the handle | 99 of 100 | 73 | 39 of 40 |
| Full string with its symbol beside it, AI writes the symbol | 97 of 100 | 143 | 36 of 40 |
| Chat, before pasted data was kept in full | 77 of 100 | 81 | – |
| Chat now | 96 of 100 | 131 | – |

Showing each name with its symbol beside it was also tried in the project chat: 73 of 80, because the AI mixed up which symbol belonged to which name. It is not used.

## Older versions (command line only)

- **Tables:** JSON arrays and Markdown tables travel as a header plus rows. About 50% fewer tokens on tabular data, nothing on prose or code.
- **Compact / Sealed codebook:** phrases (and, in Sealed, common words) become symbols from a per-chat key. Unreliable: wrong symbols decode without any warning.

| Mode | Copies exact | Questions correct | 10-turn chat |
|---|---|---|---|
| Plain | 12/12 | 36/36 | $0.00261 |
| Plain, short answers | 72/72 | 72/72 | $0.00136 |
| Tables, short answers | 72/72 | 72/72 | $0.00108 |
| Compact codebook | 26/36 | 25/36 | $0.00143 |
| Sealed codebook | 18/36 | 8/36 | $0.00130 |

## What does not work: a prompt-taught compression language

Tested on 12 texts with a copy task (2026-12-25). "Exact" means the decoded text matched letter for letter.

| Approach | Exact | Reply tokens against plain text |
|---|---|---|
| Small secret codebook, Flash | 26 of 36 | 0 to 3% fewer |
| Small secret codebook, Pro | 7 of 12 | 0 to 2% fewer |
| Big secret codebook, Pro | 7 of 12 | 4 to 6% more |
| Small secret codebook, Flash with thinking | 12 of 12 | about 12 times more (thinking is billed) |
| Big secret codebook, Flash with thinking | 6 of 12 | about 33 times more |
| LZ77 references (the core of zip), Flash | 12 of 12 | same: it never wrote a reference |
| LZ77 references, Pro | 11 of 12 | same: 5 references, one text broken |

Tables and JSON are left out of the token column for the codebooks, because their saving there comes from table packing.

Best case, if the AI could run a top compressor (Brotli) perfectly and write 12 bits per token: explanations 50% bigger, code 19% smaller, tables 42% smaller, a 10-question chat 3% smaller answer by answer. Zip output printed as text is 71% bigger for the same chat. Run `node scripts/lz.js bounds` to reproduce.

No language taught in the prompt can hide text from DeepSeek: the AI needs the key to write it, and the AI runs on DeepSeek's servers.

## All commands

    npm install
    node --test
    node scripts/privacy.js               # how much private data is caught, free
    node scripts/privacy.js train         # the same on the tuning part, and lists what was missed
    node scripts/names-bench.js ask 6     # names: two scripted chats in every mode, paid, about 4 cents
    node scripts/names-bench.js score     # runs AI-written code: read bench/results/names-code.txt first
    node scripts/research.js meaning      # and: handles, tokens. The first two are paid, a few cents
    npm run bench         # older versions, paid, a few cents
    npm run score         # runs AI-written code: read bench/results/code.txt first
    node scripts/probe.js 3   # copy test, paid. Optional: variants, model, think
    node scripts/lz.js copy   # LZ77 copy test, paid

`SYG_SCENE=bookshop` (or `project`) before `names-bench.js ask` reruns one of the two chats and keeps the saved results of the other.

Exact token counts in Chat (and so the learning of names), rebuilding the codebook and the command-line benchmarks need `npm install` and DeepSeek's tokenizer: unzip https://cdn.deepseek.com/api-docs/deepseek_v4_tokenizer.zip into `vendor/tok/`.
