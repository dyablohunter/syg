// Builds public/codebook.json. Order is priority: phrases by tokens saved, then snippets, then words.
import { writeFileSync } from 'node:fs';
import { count, ids } from './tok.js';

const L = (s) => s.trim().split(/\s*\n\s*|\s*;\s*/).filter(Boolean);
const PHRASES = L(`
in order to; as well as; for example; such as; a lot of; at the same time; on the other hand; in other words; as a result; in addition
in addition to; due to; because of; instead of; based on; according to; rather than; more than; less than; at least; at most; in general; in particular
in practice; in fact; in the case of; in case of; in terms of; with respect to; with regard to; in contrast; by contrast; even though; even if; as long as
as soon as; so that; such that; that is; this is; there are; there is; it is; is a; is an; is the; are the; of the; in the; to the; on the; for the; and the; with the; from the; by the; at the; as the; that the; into the; through the; between the; over the
of a; in a; to a; for a; with a; as a; can be; will be; should be; must be; may be; might be; could be; would be; to be; has been; have been; is not; are not; does not; do not; did not; cannot be; can also; it can; you can; you should; you need to; you want to; you may; if you; when you; if the; when the; if it; where the; which is; that are; that is not; we can; they are; you are
it is important to; it is important to note that; keep in mind that; note that; make sure; make sure that; the number of; the amount of; a number of; a set of; a list of; a series of; a variety of; a wide range of; a kind of; a type of; part of; one of the; some of the; most of the; each of the; all of the; the rest of the; the end of; the end of the; the beginning of; the same as; the difference between; the most common; the most important; the first; the second; the last; the next; the following; the same; the other; the main
depends on; depends on the; leads to; results in; refers to; known as; used to; is used to; are used to; can be used to; used for; used in; is called; consists of; responsible for; similar to; different from; compared to; related to; close to; next to; up to; out of; up with; back to; need to; needs to; want to; have to; has to; able to; tend to; try to; going to; allows you to; makes it; helps to; is known as; is made of
first of all; over time; from time to time; step by step; one at a time; at a time; each time; every time; for each; for every; per day; per second; as follows; and so on; of course; whether or not; no longer; not only; but also; not just; until the; before the; after the; during the; without the; under the; around the; against the; about the; while the; because the; because it; then the; and then; and a; or a; and it; but it; so the; means that; means the; this means; this makes; this allows; in this case; for this reason; for instance; which means; which makes; however, the
does this; how to; what is; how does; explain how; write a; write a function; give me; return the; what are the; in simple terms; time complexity; space complexity; the function returns; the input; the output; the result; the user; the server; the client; the browser; the data; the value; the values; the list; the array; the string; the function; the object; the database; the code; the system; the process; the original; the current; the whole; the entire
best practices; pros and cons; trade-off; trade-offs; high-level; low-level; real-world; long-term; short-term; open source; machine learning; operating system; programming language; error handling; carbon dioxide; water vapor
here is; here is a; here are; here are the; let me know if you; let me know if you have any questions; would like; if you want; if you need
`);
const SNIPPETS = [
  '```javascript\n', '```python\n', '```json\n', '```js\n', '\n```\n', '\n```\n\n', 'function ', 'return ', 'const ', 'export ', 'async function ', 'await ',
  'console.log(', 'JSON.stringify(', 'JSON.parse(', 'Object.keys(', 'Object.entries(', 'Array.isArray(', 'Math.floor(', 'Math.max(', 'Math.min(', 'new Map()', 'new Set()', 'new Error(', 'throw new Error(',
  '.length', '.push(', '.map(', '.filter(', '.reduce(', '.forEach(', '.slice(', '.join(', '.split(', '.includes(', '.sort((a, b) => ', '.has(', '.get(', '.set(', '.toLowerCase()', '.trim()', '.replace(',
  'for (let i = 0; i < ', '; i++) {\n', 'for (const ', 'if (', ') {\n', ') {\n    ', '});\n', '}\n\n', ' === ', ' !== ', ' => ', ' => {\n', ' && ', ' || ', 'return null;\n', 'return true;\n', 'return false;\n', '  }\n', '    }\n', '  } else {\n',
  'def ', 'def __init__(self', 'self.', 'if __name__ == "__main__":\n', 'for i in range(', ' in range(len(', 'import ', 'from typing import ', 'raise ValueError(', 'return result', 'if not ', ' is None:\n', 'print(f"', 'isinstance(',
];
const WORDS = L(`
the;of;and;to;a;in;is;it;that;for;on;with;as;are;be;this;by;at;from;or;an;not;have;has;had;was;were;but;they;you;we;he;she;I;your;their;our;his;her;its;them;us;me;my;which;who;what;when;where;why;how;if;then;than;so;because;while;although;though;however;therefore;also;only;just;even;still;more;most;less;least;many;much;few;some;any;all;each;every;both;either;neither;no;yes;other;another;same;different;such;very;too;quite;often;usually;always;never;sometimes;again;already;soon;now;today;later;first;second;third;last;next;before;after;during;until;since;between;within;without;through;across;into;onto;over;under;above;below;around;about;against;toward;up;down;out;off;back;away;here;there;can;could;will;would;should;must;may;might;do;does;did;done;been;being
make;makes;made;making;use;uses;used;using;get;gets;give;gives;given;take;takes;taken;taking;go;goes;going;come;comes;see;look;find;found;know;known;think;want;need;needs;work;works;working;help;helps;keep;keeps;let;put;set;run;runs;running;start;starts;stop;turn;turns;move;moves;moving;change;changes;show;shows;hold;holds;call;called;calls;add;adds;added;create;creates;created;build;built;write;written;read;reads;send;sends;sent;store;stores;stored;return;returns;pass;passes;check;checks;allow;allows;cause;causes;become;becomes;reach;reaches;form;forms;fall;falls;rise;rises;absorb;reflect;require;requires;include;includes;contain;contains;provide;provides;explain;describe;compare;list;follow;follows;happen;happens;mean;means;depend;grow;grows;learn;try;ask;answer;say;tell;like;save;saves;cost;costs;keep;avoid;reduce;reduces;increase;increases;handle;handles
time;times;way;ways;thing;things;people;person;day;days;year;years;hour;hours;minute;minutes;number;numbers;part;parts;place;point;points;case;cases;example;examples;reason;reasons;problem;problems;question;questions;result;results;idea;fact;system;systems;process;program;code;function;functions;value;values;name;names;key;keys;type;types;data;file;files;page;pages;line;lines;word;words;string;strings;array;arrays;object;objects;item;items;input;output;table;tables;row;rows;column;index;user;users;server;servers;client;browser;network;internet;computer;computers;memory;database;query;queries;request;requests;response;error;errors;test;tests;model;version;copy;state;step;steps;order;size;length;level;amount;group;water;air;light;heat;energy;sun;earth;moon;land;sea;ocean;surface;ground;plant;plants;cell;cells;food;body;heart;blood;world;country;city;home;house;money;price;market;company;business;job;team;book;books;life;side;end;top;bottom;middle;center;rest;kind;area;space;power;force;speed;weight;temperature;pressure;color;blue;red;green;white;black
good;better;best;bad;new;old;young;big;bigger;large;larger;small;smaller;long;longer;short;shorter;high;higher;low;lower;fast;faster;slow;slower;easy;hard;simple;complex;clear;full;empty;open;closed;free;safe;strong;weak;hot;warm;cold;cool;dry;wet;deep;wide;early;late;common;important;main;whole;single;multiple;several;certain;specific;general;similar;possible;able;available;useful;correct;wrong;true;false;real;own;local;public;private;current;original;original;extra;direct;directly;quickly;slowly;easily;together;instead;almost;enough;once;twice;one;two;three;four;five;six;ten;hundred;thousand;million;zero;half
`);

const cost = (t, k) => count(k === 'w' && t !== 'I' ? ' ' + t : t);
const seen = new Set();
const pick = (list, k) => list.filter((t) => !seen.has(k + t) && seen.add(k + t)).map((t) => ({ t, k, saves: cost(t, k) - 1 }));
const phrases = pick(PHRASES, 'w'), snippets = pick(SNIPPETS, 'c'), words = pick(WORDS, 'w');
// Interleave phrases and snippets by saving, so a size limit keeps the most valuable of both.
const saving = [...phrases, ...snippets].filter((e) => e.saves > 0).sort((a, b) => b.saves - a.saves);
const longWords = words.filter((e) => e.saves > 0);
const entries = [...saving, ...longWords, ...words.filter((e) => e.saves <= 0)];

const range = (a, b) => {
  const r = [];
  for (let c = a; c <= b; c++) { const s = String.fromCodePoint(c), t = ids(s); if (t.length === 1) r.push([t[0], s]); }
  return r.sort((x, y) => x[0] - y[0]).map((x) => x[1]); // low ids are the most frequent characters
};
const alphabets = { cjk: range(0x4e00, 0x9fff).slice(0, entries.length + 50).join(''), hangul: range(0xac00, 0xd7a3).join('') };
// Name symbols must also cost one token after a space, because names usually follow one.
alphabets.names = [...alphabets.hangul].filter((s) => ids(' ' + s).length === 1).join('');
writeFileSync(new URL('../public/codebook.json', import.meta.url), JSON.stringify({ entries, alphabets }, null, 0));
console.log({ dropped: phrases.length + snippets.length - saving.length, compact: saving.length + longWords.length, sealed: entries.length, cjk: [...alphabets.cjk].length, names: [...alphabets.names].length, hangul: [...alphabets.hangul].length });
console.log('saves histogram', saving.reduce((h, e) => ({ ...h, [e.saves]: (h[e.saves] || 0) + 1 }), {}));
