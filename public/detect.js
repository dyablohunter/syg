// Finds private values in a text. No dependencies, no network; runs in browsers and Node.
// Each rule is [pattern, what the AI is told it is, optional extra check]. A pattern with a group ends with it, and only the group is private.
// Order matters: earlier rules win. Measure every change with: node scripts/privacy.js train
const G = String.raw`(?:[\s|:*=#"'()\[\],>\-\x60]|\b(?:is|are|was|the|a|an|of|with|for|this|my|your|our|its|their|his|her|and|number|numbers|no|id|ids|code|value|key|named|as|such|which|unique|following|called|set|to|used|identifier|transaction|document|integration|review|swift|bic|on|date)\b\.?){1,60}?`;
const IS = String.raw`(?: [\w'’-]+){1,8} (?:is|are|was|will be)[\s:*"'\x60]{1,6}`; // "the PIN for this project is 1234"
const labelled = (labels, value, flags = 'gi') => new RegExp(String.raw`(?<![A-Za-z])(?:${labels})(?:s|es)?(?:${G}|${IS})(?<![\w-])(${value})(?![\w-])`, flags);
const CODE = String.raw`(?=[\w-]*\d)[A-Za-z0-9][\w-]{2,}`; // letters, digits and dashes with at least one digit
const luhn = (s) => { let t = 0, dbl = false; for (const c of s.replace(/\D/g, '').split('').reverse()) { let d = +c; if (dbl && (d *= 2) > 9) d -= 9; t += d; dbl = !dbl; } return t % 10 === 0; };
const iban = (s) => { const c = s.replace(/ /g, ''); let r = 0; for (const ch of c.slice(4) + c.slice(0, 4)) r = Number(String(r) + parseInt(ch, 36)) % 97; return r === 1; };
const ipv6 = (s) => { const g = s.split('/')[0].split(':').filter(Boolean); return g.every((x) => x.length <= 4) && (s.includes('::') ? g.length >= 3 : g.length === 8); };
const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*';
const DATE = String.raw`\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|${MONTH}\.? \d{1,2}(?:st|nd|rd|th)?,? \d{4}|\d{1,2}(?:st|nd|rd|th)? (?:of )?${MONTH},? \d{4}`;
const STREET = 'Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Drive|Dr|Boulevard|Blvd|Court|Ct|Place|Pl|Way|Terrace|Ter|Trail|Trl|Circle|Cir|Highway|Hwy|Parkway|Pkwy|Square|Sq|Loop|Run|Crescent|Close';
const CAP = String.raw`\p{Lu}[\p{Ll}'’]+(?:-\p{Lu}\p{Ll}+)?`;
const NOBODY = /^(?:Sir|Madam|Team|Customer|Client|Sirs|All|Everyone|Colleague|Friend|Reader|Hiring|Valued|User|Member|Parent|Student|Applicant|Mr|Mrs|Ms|Dr|Editor|Santa)s?\b|\b(?:Team|Committee|Department|Office|Owner|Manager|Support|Board|Members?)$/;

export const PRIVATE = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[^]*?-----END [A-Z ]*PRIVATE KEY-----/g, 'key'],
  [/(?<![A-Za-z])(?:https?|ftps?|sftp|ssh|wss?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqps?):\/\/[^\s<>"')\]]*[^\s<>"')\].,;:!?*]/gi, 'link'],
  [/(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu, 'email address'],
  [/(?<![A-Za-z])(?:password|passwd|passcode|passphrase|pwd|pass phrase)s?(?:(?:[\s|:*="'\x60(,-]|\b(?:is|was|to|the|my|your|a|as|of|for|this|account|set|currently|e\.g\.)(?!\w)){1,40}?|(?: [\w'’-]+){1,8} (?:is|was|will be)[\s:*"'\x60]{1,6})(?<![\w$])(?!process\.|os\.|import\.|env\b)((?=[^\s"'\x60,;<>|]*[\d$@#%^&!])[^\s"'\x60,;<>|(){}]{5,}[^\s"'\x60,;<>|(){}.*])/gi, 'password'],
  [/(?<![A-Za-z])cookies?(?:[\s|:*"'\x60(-]|\b(?:value|is|http|the|named|header|set)\b){1,40}?([\w-]+=[^\s;|"'\x60]{4,}(?:;\s*(?:Expires=\w{3}, [\w :-]+?GMT|(?:Path|Max-Age|Domain|SameSite)=[^\s;|"'\x60,.]*|HttpOnly|Secure))*)/gi, 'cookie'],
  [/(?<![\w-])(?:eyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]{8,})?|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[abeprs]-[\w-]{10,}|hf_\w{20,}|(?:sk|pk|rk|api|key|token|secret|read|write|live|test)[_-](?:\w+[_-])*(?=\w*\d)[A-Za-z0-9]{16,})(?![\w-])/g, 'key'],
  [labelled(String.raw`api[ _-]?key|(?:access|auth|bearer|secret|session|refresh)[ _-]?(?:key|token|id)|client[ _-]?secret|secret`, String.raw`(?=[\w-]*\d)[\w-]{8,}`), 'key'],
  [/(?<![\w-])[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?(?![\w-])/g, 'bank account', iban],
  [/(?<![\w.-])(?:\d{4}([ -])\d{4}\1\d{4}\1\d{1,7}|\d{4}[ -]\d{6}[ -]\d{4,5})(?![\w-]|\.\d)/g, 'card number', null, 0],
  [/(?<![\w.-])\d{13,19}(?![\w-]|\.\d)/g, 'card number', luhn],
  [/(?<![\w-])\d{3}-\d{2}-\d{4}(?![\w-])/g, 'ID number'],
  [labelled(String.raw`cvv2?|cvc2?|security code|pin(?: code)?|one[- ]time code|otp|last four digits`, String.raw`\d{3,8}`), 'security code'],
  [labelled(String.raw`date of birth|birth[ _-]?date|birthday|d\.?o\.?b\.?|born`, DATE), 'birth date'],
  [labelled(String.raw`swift(?:[ /_-]?bic)?|bic`, String.raw`(?=\w*\d)[A-Za-z0-9]{8,12}`), 'bank code'],
  [labelled(String.raw`(?:account|acct|routing|iban|card|policy|passport|licen[cs]e|certificate|permit|registration|social security|insurance|beneficiary|tax(?:payer)?|identification|national id|medical record|record|membership|vehicle|device|biometric|tracking|batch|imei|serial)(?:[ _-]?(?:number|no|id|identifier|identification|template|code|num))+|(?:customer|client|employee|staff|member|patient|user|unique|student|national|personal|transaction|biometric|device|vehicle|driver|badge)[ _-]?(?:ids?|numbers?|no|identifiers?|identification)|employee|ssn|ein|itin|tin|vin|mrn|imei|cnp|acct`, CODE), 'ID number'],
  [/(?<![A-Za-z])(?:[Ll]icen[cs]e|LICEN[CS]E|[Nn]umber|[Rr]egistration)[ _-]?(?:[Pp]late|PLATE)s?(?:[\s|:*#"'(),]|\b(?:[Nn]umber|is|was|of|the|with|a)\b){1,60}?(?<!\w)((?=[A-Z -]*\d)[A-Z0-9]{1,8}(?:[ -][A-Z0-9]{1,4}){0,2})(?![\w-])/g, 'licence plate'],
  [/(?<![\w-])(?=[A-Z0-9]*[A-Z])(?=(?:[A-Z]*\d){5})[A-HJ-NPR-Z0-9]{17}(?![\w-])/g, 'ID number'],
  [/(?<![\w:-])[0-9a-f]{2}(?:([:-])[0-9a-f]{2})(?:\1[0-9a-f]{2}){4}(?![\w:-])/gi, 'network address', null, 0],
  [/(?<![\w:.])[0-9a-f]{0,4}:[0-9a-f:]*:[0-9a-f:]*(?:\/\d{1,3})?(?![\w:])/gi, 'network address', ipv6],
  [/(?<![\w.]|\bversion )(?!127\.|0\.0\.0\.0)(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\w]|\.\d)/gi, 'network address'],
  [/(?<![\w.]|\w-)(?:\+\d(?:[ .()-]{0,2}\d){7,14}|0\d{1,4}(?:[ .-]?\d{2,4}){2,4}|(?:1[ .-])?(?:\(\d{3}\) ?|\d{3}[ .-])\d{3}[ .-]\d{4})(?:(?: ?x| ?ext\.? ?)\d{1,6})?(?!\w|[.-]\w)/g, 'phone number'],
  [new RegExp(String.raw`(?<![\w.-])\d{1,6}[A-Za-z]?(?: (?:[NSEW]|North|South|East|West))?\.?(?: (?:${CAP}|\d{1,3}(?:st|nd|rd|th))){1,4}? (?:${STREET})\b(?:\.? (?:[NSEW]{1,2}\b|North|South|East|West))?(?:,? (?:Apt|Apartment|Suite|Ste|Unit|Floor|#)\.? ?[\w-]+)?`, 'gu'), 'address'],
  [new RegExp(String.raw`(?:\b[Mm]y (?:full )?name is|\b[Ii](?: am|['’]m) (?=${CAP} \p{Lu})|\b(?:[Ff]irst|[Ll]ast|[Ff]ull|[Mm]iddle|[Cc]ustomer|[Pp]atient|[Ee]mployee|[Cc]lient|[Cc]ontact)[ _-][Nn]ame(?: is)?|\b(?:Mr|Mrs|Ms|Mx|Miss|Dr|Prof)\b\.?|\bDear(?: (?:Mr|Mrs|Ms|Mx|Miss|Dr|Prof)\b\.?)?)[ \t:*|"]{1,24}(${CAP}(?: (?:\p{Lu}\. )?${CAP}){0,2})(?![\p{L}\p{N}])`, 'gu'), 'name', (v) => !NOBODY.test(v)],
];
/** Every value a rule finds in the text, as [start, value]. Uses exec, because matchAll compiles the pattern again on every call. */
export function find(text, [re, , ok, whole]) {
  const out = []; re.lastIndex = 0;
  for (let m; (m = re.exec(text));) { const v = whole === 0 ? m[0] : m[1] ?? m[0]; if (!v) { re.lastIndex++; continue; } if (!ok || ok(v)) out.push([m.index + m[0].length - v.length, v]); }
  return out;
}

/** The private parts of a text as [start, end, what]. Overlapping finds are joined, so a half-recognised value is still hidden whole. */
export function privateParts(text, rules) {
  const all = rules.flatMap((rule) => [...find(text, rule)].map(([i, v]) => [i, i + v.length, rule[1]])).sort((a, b) => a[0] - b[0] || b[1] - a[1]), out = [];
  for (const s of all) { const last = out.at(-1); if (last && s[0] < last[1]) last[1] = Math.max(last[1], s[1]); else out.push(s); }
  return out;
}

const STARTERS = /^(?:Hello|Hi|Hey|Ask|Tell|Write|Please|Thanks|Thank|Give|Make|Send|Email|Call|Let|The|This|That|These|My|Our|Your|His|Her|Their|What|Who|When|Where|Why|How|Is|Are|Can|Could|Does|Do|Did|Will|Would|Should|If|In|On|At|For|From|To|And|But|With|I|We|You|He|She|It|They|A|An|Now|Then|Explain|Show|Use|Fix|Add|Create|Summari[sz]e|Translate|Compare|List|Find|Help|Dear|About|Meet|Remind|I['’]m|I['’]ve|It['’]s|What['’]s|Who['’]s|Here|There) /;
const COMMON = /^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December|English|I|JavaScript|Python|TypeScript|Java|React|Excel|Google|Christmas|OK|JSON|CSS|HTML|SQL|API)$/;
/** Capitalised words that may be names of people, companies or places. Only a hint for the person typing, who decides. */
export function maybeNames(text) {
  const out = new Set(), P = String.raw`\p{Lu}[\p{L}\p{N}'’-]*`;
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}_$@#/.])${P}(?: ${P})*(?![\p{L}\p{N}_$(@/])`, 'gu'))) {
    const start = !/[\p{L}\p{N},;)'"’”-]\s*$/u.test(text.slice(Math.max(0, m.index - 20), m.index)); let v = m[0];
    while (STARTERS.test(v)) v = v.replace(STARTERS, '');
    v = v.replace(/['’]s$/, '');
    if (start && v === m[0] && !v.includes(' ')) continue; // the first word of a sentence always has a capital
    if (v.length > 1 && !COMMON.test(v) && !STARTERS.test(v + ' ')) out.add(v);
  }
  return [...out];
}
