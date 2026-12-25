# 🔒 SYG

**Chat with an AI without telling it who you are talking about.**

SYG runs on your computer, between you and the AI. It swaps names, emails, phone numbers, passwords and other private words for symbols before a message is sent. The AI answers using the symbols, and your browser turns them back into your words.

![The SYG chat page: a message with a name, an email address and a phone number, and below it what was really sent](docs/screenshot.png)

| | |
|---|---|
| **You type** | Write a short, kind email to Maria Ionescu (maria@example.test). Her parcel from Harborlight Logistics is late |
| **The AI gets** | Write a short, kind email to 바 (발). Her parcel from 교 is late |
| **The AI answers** | Hi 바, I wanted to check in about the parcel from 교… |
| **You read** | Hi Maria Ionescu, I wanted to check in about the parcel from Harborlight Logistics… |

## Why use it

- **You see it before you send it.** While you type, SYG shows what will be hidden and points out possible names it will not hide. One tap hides them.
- **The key stays with you.** The list that links symbols to your private words never leaves your browser. The AI is only told "private name" or "private email address".
- **Answers come back complete.** Each symbol always turns back into exactly the same word. A symbol the AI makes up is marked, never guessed.
- **You can check.** "See what was sent" under each message shows the exact text.
- **It costs about the same.** Long names that are not private also travel as one symbol, so chats full of them can even cost less.

## Start

You need [Node.js](https://nodejs.org) 24 or newer and a [DeepSeek API key](https://platform.deepseek.com).

```sh
git clone https://github.com/dyablohunter/syg.git
cd syg
echo "DEEPSEEK_API_KEY=your-key" > .env
node server.js
```

Open **http://127.0.0.1:3000**, click an example and watch the check above the message box.

> On Windows, create the `.env` file in a text editor instead of using `echo`.

## How it works

```mermaid
flowchart LR
  A["You type<br/>Email Maria Ionescu"] --> B{"SYG in your browser<br/>finds private words"}
  B -- "Email 바" --> C["DeepSeek"]
  C -- "Hi 바, …" --> D["SYG turns symbols<br/>back into words"]
  D --> E["You read<br/>Hi Maria Ionescu, …"]
  B -. "바 = Maria Ionescu<br/>stays on your computer" .-> D
```

1. **Find.** SYG looks for your own list of private words and for things it recognises by itself.
2. **Swap.** Each private word gets one symbol for the whole chat, so the AI can still follow who did what.
3. **Clean up.** If you mark a word private later, SYG also removes it from the earlier messages, which are sent again with every question.
4. **Check.** Before sending, SYG looks once more for private words it knows. If one is still there, nothing is sent.

## How much does it catch?

Tested on 1,000 documents about made-up people that were not used to build the detectors ([Nemotron-PII](https://huggingface.co/datasets/nvidia/Nemotron-PII) by NVIDIA, CC BY 4.0).

| Kind of private data | Hidden with no help |
|---|---|
| IP and MAC addresses | 100% |
| Social security and tax numbers | 100% |
| Phone and fax numbers | 99.6% |
| Email addresses | 99.5% |
| Links | 99.5% |
| Card numbers | 99.3% |
| Birth dates | 99.2% |
| Bank, customer, medical and other ID numbers | 94.7% |
| Passwords, keys, PINs and security codes | 83.1% |
| Street addresses | 74.6% |
| **People's names** | **36.0%** |
| **Companies and user names** | **1.3%** |

**Names need your help.** SYG cannot reliably tell that a word is a name. Add names to "My private words" or tap them while you type, and SYG hides them wherever they appear as whole words.

Run the test yourself with `node scripts/privacy.js`. It is free and calls no AI.

## What SYG does not protect

- **What you don't hide.** Anything SYG misses and you don't list is sent as you typed it. Read the check before you press Send.
- **The story around the words.** "The mayor of 바 who resigned in May" can still point to one person.
- **Tasks that need the hidden value.** The AI cannot work out an age from a hidden birth date or tell you what a hidden link says.
- **Spelling variants.** `Maria` does not cover `Mariana`, `MariaTable` or `Mária`. List each one.
- **Your own computer.** Your list of private words is saved unencrypted in your browser until you empty the box.

SYG is an experiment and has had no security audit. It hides words; it does not encrypt your chat, and it does not make you compliant with privacy laws such as GDPR. Don't rely on it alone for data you are legally required to protect.

## What does it cost?

Measured on `deepseek-flash`, 8 chats of 10 questions each:

| Chat | Size of answers | Cost | Right answers |
|---|---|---|---|
| Software project with many long names | 15% smaller | 8% less | 78 of 80 (normal chat: 80 of 80) |
| Everyday chat | same | 2% more | not checked |

SYG's rules add about 240 tokens to each request, but only once a chat has something to swap. A single short question can therefore cost more, usually by a few thousandths of a cent. Both wrong answers came from shortened names in code, so check code the AI writes.

## Good to know

- **Your API key** stays in `.env` and is used only by the small server on your computer, which accepts connections only from that computer and saves no messages.
- **Exact token counts** are optional and need DeepSeek's tokenizer. Run `npm install`, then unzip [this file](https://cdn.deepseek.com/api-docs/deepseek_v4_tokenizer.zip) into `vendor/tok/`.
- **Only DeepSeek** is supported so far. SYG was tested in English.

## For developers

```sh
node --test                 # all tests (needs no key)
node scripts/privacy.js     # the privacy test (free)
```

| File | What it does |
|---|---|
| [public/detect.js](public/detect.js) | Finds private values. Add new kinds here. |
| [public/names.js](public/names.js) | Swaps words for symbols and back, and runs a whole chat |
| [public/app.js](public/app.js) | The page |
| [server.js](server.js) | Passes requests to DeepSeek and keeps the key out of the browser |

The detectors and the symbol code have no dependencies and run in any modern browser or in Node.

SYG began as an attempt to teach an AI a compressed, secret language. That did not work, and [the research notes](docs/research.md) explain why, with all measurements.

## License

[MIT](LICENSE)
