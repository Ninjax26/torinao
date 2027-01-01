import { createHash } from "node:crypto";
import { kindOf, Numbers } from "./numbers.js";

// Saved answers end up in a repository, so everything that could open an account is taken out first.
const SECRET = /pass(word|wd|phrase|code)([-_]?(hash|salt))?$|pwd$|access[-_]?key([-_]?id)?$|^(auth|pin)$|secret|token$|jwt$|bearer$|api[-_]?key$|private[-_]?key$|^authorization$|cookies?$|credentials?$|signature$|csrf|xsrf|^(sig|sid|otp|cvv|ssn)$|\.sid$|session[-_]?id$|(recovery|backup|verification|one[-_]?time)[-_]?codes?$|mnemonic$|(seed|recovery)[-_]?phrase$|aadha+r([-_]?(number|num|no))?$|(passport|social[-_]?security|national[-_]?id|tax[-_]?id|licen[cs]e[-_]?plate|pan[-_]?card)[-_]?(number|num|no)$|^(tax|national)[-_]?id$/i;
// Papers that are only a number when the name does not say so.
const PART = /^(value|number|num|no|raw|full|national|international|formatted)$/i, DOCUMENT = /^passport$|(voter|driv(er|ing)s?[-_]?licen[cs]e)([-_]?(id|no|num|number))?$/i;
// The words of an app are often sent as { forgotPassword: "Forgot your password?" }. Such a label repeats its own name in a
// sentence without digits, which a real password does not. Names a form also uses, such as password and newPassword, are
// never taken for a label.
const ACTION = /forgot|lost|reset|change|enter|show|hide|sign[-_]?in|log[-_]?in|create|copy|generate|missing|invalid|wrong|incorrect|choose/i;
const NOUN = /(password|passcode|passphrase|secret|token|api[-_]?key|credentials?|(?:recovery|backup|verification)[-_]?codes?)$/i, letters = (text: string) => text.toLowerCase().replace(/[^\p{L}]/gu, "");
const isLabel = (key: string, value: string) => {
  const noun = NOUN.exec(key)?.[1];
  return noun !== undefined && ACTION.test(key) && value.length <= 120 && /\s/.test(value.trim()) && /^[\p{L}\p{P}\s]+$/u.test(value) && letters(value).includes(letters(noun));
};
// The name in a { name, value } pair. People see some of these, so "API key" counts as well, but "Secret garden" is a place.
const named = (item: unknown): string | undefined => {
  if (typeof item !== "string") return undefined;
  const name = item.trim().replace(/\s+/g, "_");
  return SECRET.test(name) && (!/\s/.test(item.trim()) || NOUN.test(name)) ? name : undefined;
};
// One long word of mixed letters and digits, which is how keys look and names do not.
const RANDOM = /^(?=.*\d)(?=.*[a-z])[\w+/=.~-]{16,}$/i, KNOWN = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$|^\d{4}-\d\d-\d\dT|^https?:|@/i;
// In an address, these belong to a sign-in that is being finished.
const IN_ADDRESS = /^(code|state|nonce|key|ticket)$|^x-(amz|goog)-/i;
// But state=in_progress and key=created_at only filter or sort a list, and code=US is a country.
const ordinary = (name: string, value: string) => /^(state|key)$/i.test(name) ? /^[a-z]{1,14}([ _.-][a-z]{1,14})*$/i.test(value) : /^code$/i.test(name) && /^[a-z]{2,3}$/i.test(value);
// Keys and codes jump between capitals, small letters and digits all the time. Words, names of things and dates do not.
const jumpy = (text: string) => text.length / (text.match(/[A-Z]?[a-z]+|[A-Z]+|\d+/g)?.length ?? 1);
export const isCode = (text: string) => {
  if (!/[a-z]/i.test(text) || /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(text)) return false;
  // Dates such as 20241227T100000Z, and the lines of a drawing such as M3-3V5a2-2H5V3h14v14z.
  if (/^\d{8}T\d{6}Z?$/.test(text) || /^[mlhvcsqtaz\d-]+$/i.test(text)) return false;
  const parts = text.split(/[-_]/), whole = parts.join(""), mixed = /\d/.test(whole) && /[a-z]/.test(whole) && /[A-Z]/.test(whole);
  // Names such as isIPv4MappedAddress jump too, but are mostly made of words.
  const words = whole.match(/[A-Z]?[a-z]{3,}/g) ?? [];
  if (/[A-Z]/.test(whole) && words.length > 1 && words.join("").length >= whole.length * .55 && words.filter(word => /[aeiouy]/i.test(word) && !/[^aeiouy]{5}|[jqxz][^aeiouy]|[aeiouy]{3}/i.test(word)).length === words.length) return false;
  return parts.some(part => part.length >= 16 && jumpy(part) <= (/\d/.test(part) ? 5 : 3.2)) || parts.some(part => part.length >= 10) && jumpy(whole) <= 2.4 || mixed && jumpy(whole) <= 2.6;
};
const JWT = /\beyJ[\w-]{6,}\.([\w-]+)\.[\w-]*/;
// Files inside text, such as a picture, are left alone. So are file names, because the app's own server has to find them.
const FILE = /data:[\w/+.-]+;base64,[\w+/=]+|[A-Za-z\d+/]{200,}={0,2}/, CODE = /(?<![\w-])[\w-]{16,}(?![\w-])(?!\.\w{2,5}\b)/;
// Base64 that starts like JSON. It may hold a whole login.
const PACKED = /(?<![\w+/-])(?:base64-)?(?:eyJ|W3si)[\w+/-]{8,}={0,2}/;
const PIECE = new RegExp(`${JWT.source}|${PACKED.source}|${FILE.source}|${CODE.source}`, "g");
// In the address of a request, a file name is cleaned too. The app may have built it from an id that has a stand-in now.
const CODE_IN_REQUEST = /(?<![\w%-])[\w-]{16,}(?![\w-])/g;
const KEYS = /\b(sk|pk|rk)[-_][\w-]{16,}|\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\bA[KS]IA[0-9A-Z]{16}\b|(?<!firebase:\w{1,30}:)\bAIza[\w-]{30,}|\bxox[abprs]-[\w-]{10,}|\bya29\.[\w-]{20,}|\bglpat-[\w-]{16,}|\bnpm_\w{36}|\bhf_\w{30,}|\bwhsec_[\w+/=-]{16,}|\bshp(at|ca|pa|ss)_[\da-f]{32}|\bSG\.[\w-]{16,}\.[\w-]{16,}|\bdop_v1_[\da-f]{64}/g;
// The secret half of an AWS key is 40 letters with "/" and "+" between them, which also cut it into pieces that look harmless.
const SLASHED = /(?<![\w+/-])(?=[\w+/]*[/+])(?=[\w+/]*[a-z])(?=[\w+/]*[A-Z])(?=[\w+/]*\d)(?:[A-Za-z\d+/]{40}(?![\w+/=-])|[A-Za-z\d+/]{43}=(?!=))/g;
// A link that resets a password or accepts an invitation opens something for whoever has it, also when it only holds an id.
const OPENS = /(\/[\w-]*(?:reset|forgot|recover|verif|confirm|activat|invit|magic|unsubscribe|set-?password)[\w-]*)((?:[/?][^\s"'<>\\)]*)+)/gi, UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
// A password inside an address, such as postgres://app:password@db/main, and a private key written out in full.
const IN_LOGIN = /(\b[a-z][a-z\d+.-]{0,20}:\/\/[^\s:@/?#"'<>\\]*:)([^\s@/?#"'<>\\]+)(?=@)/gi, PRIVATE = /(-----BEGIN ([A-Z ]*PRIVATE KEY(?: BLOCK)?)-----)([\s\S]{0,20000}?)(-----END \2-----)/g;
// Settings and headers are often lists of { key: "api_token", value: "..." }, where only the first half says what the second is.
const NAMES = ["key", "name", "field", "header"], VALUE = /^val(ue)?$/i;
const IN_TEXT = /((?:^|[?&#;])([\w.%-]+)=)([^&\s"'<>#\\]+)/gm;
const AUTH_HEADER = /(\bAuthorization:[ \t]*(?:Bearer|Basic)[ \t]+)([^\s"',;<>\\]+)/gi;
const EMAIL = /\b(?:[\w.+-]|%2B){1,64}(@|%40)[\w-]+(?:\.[\w-]+)+\b/g;
// The same names outside JSON: login(password: "...") in GraphQL, phone="..." in XML, <password>...</password>, form fields and
// tables in HTML, and "password: ..." on a line of its own. Each part has a limit, so that no text can make this slow.
const NAMED_HINT = /pass|pwd|secret|token|key|auth|pin|otp|cv[vc]|csrf|xsrf|phone|mobile|tel|fax|cell|sms|whatsapp|contact|landline|card|iban|acc|bank|pan|upi|vpa|aadha|ssn|passport|licen|credential|session|cookie|jwt/i;
const QUOTED = /(?<![\w$-])((?:\\{0,3}["'])?)([\w$.-]{2,40})\1(\s{0,4}[:=]\s{0,4})(\\{0,3}["'`])([^\n<>"'`\\]{1,300})\4/g, BARE = /(["'])([\w-]{2,40})\1(\s{0,4}:\s{0,4})(\d{7,19})(?![\w.])/g;
const ELEMENT = /(<(?:[\w-]{1,20}:)?([\w.-]{2,40})(?:\s[^<>]{0,300})?>\s{0,20})([^<>]{1,300}?)(?=\s{0,20}<\/)/g, FIELD = /<(?:input|meta|data|param)\b[^<>]{1,1000}>/gi;
const CELLS = /(>\s{0,20})([^<>\n]{2,40}?)(\s{0,20}(?:<[^<>]{0,200}>\s{0,20}){1,4})([^<>]{3,60}?)(?=\s{0,20}<)/g, LINE_OF = /^([ \t]{0,20}(?:- )?)([\w.-]{2,40})(:[ \t]{1,4})([^\s"'`{[|>&*#][^\s]{0,200})[ \t]*$/gm;
// What stands there when it is code, a setting or an explanation, and not somebody's password.
const NOT_ONE = /^(true|false|null|none|undefined|required|optional|string|text|hidden|on|off|yes|no|new|current|(new|current)-password|\w*password|\*+|•+|\$\{?[\w.]+\}?|\{\{.*\}\}|%\w+%)$/i;
export const REMOVED = "removed-by-torinao";
// Some messages give a login without naming its parts, such as ["login", "ada", "her password"].
const SIGNS_IN = /^(.*[./:_-])?(log_?in|sign_?in|auth|authenticate|authorize)$/i;
// One JSON per line, as streamed answers have it. Server-sent events write "data:" in front, SockJS an "a".
const LINE = /^(data: ?|a)?([[{].*)$/, BREAK = /(\r?\n|\u001e)/;

export class Cleaner {
  private people = new Map<string, string>();
  private secrets = new Set<string>();
  removed = 0;
  private live = false;
  private swaps = new Map<string, string>();
  private numbers: Numbers;
  // The text that is cleaned again, if any. New stand-ins go on after the ones that are already in it.
  private readonly before: number;
  constructor(earlier = "") {
    this.before = Math.max(0, ...[...earlier.matchAll(/\bperson(\d{1,6})(?:@|%40)example\.com/g)].map(([, number]) => Number(number)));
    this.numbers = new Numbers(Numbers.after(earlier), () => { this.removed++; });
  }

  // Remembers a secret, so that sweep() finds it wherever else it turns up.
  secret(value: string) { if (value.length >= 10 && !value.includes(REMOVED)) this.secrets.add(value); }
  private remove(value: string): string { if (value === REMOVED) return value; this.secret(value); this.removed++; return REMOVED; }
  // The last look at a finished file: the same secret may also be somewhere it was not named as one.
  sweep(source: string): string {
    for (const secret of [...this.secrets].sort((a, b) => b.length - a.length)) {
      // A number stays a number, and is not looked for inside a longer one, or the answer could no longer be read.
      if (/^\d+$/.test(secret)) { source = source.replace(new RegExp(`(?<!\\d)${secret}(?!\\d)`, "g"), () => { this.removed++; return "1".repeat(secret.length); }); continue; }
      for (const form of new Set([secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)])) {
        if (source.includes(form)) { source = source.replaceAll(form, REMOVED); this.removed++; }
      }
    }
    for (const [id, other] of this.swaps) source = source.replaceAll(id, other);
    return this.numbers.sweep(source);
  }

  private email(address: string, at: string): string {
    const key = address.toLowerCase().replace("%40", "@").replaceAll("%2b", "+");
    if (key.endsWith("@example.com") || address.startsWith(`${REMOVED}@`)) return address;
    if (!this.people.has(key)) this.people.set(key, `person${this.before + this.people.size + 1}`);
    return `${this.people.get(key)}${at}example.com`;
  }
  // An app often reads who is signed in from its token. That part stays; the part that proves it does not.
  private jwt(token: string, payload: string): string {
    if (token.endsWith(`.${REMOVED}`)) return token;
    this.removed++; this.secret(token); this.secret(token.slice(token.lastIndexOf(".") + 1));
    let inside = payload;
    try { inside = Buffer.from(JSON.stringify(this.value(JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))))).toString("base64url"); } catch { /* not readable, so it is kept as it is */ }
    return `${token.slice(0, token.indexOf("."))}.${inside}.${REMOVED}`;
  }
  // A code may open something, or only be the number of a thing. It gets a stand-in that is the same everywhere,
  // because an app often uses it to ask for the next thing.
  private code(code: string, before: string): string {
    // Firebase finds its login by a name that holds the app's public key.
    return !isCode(code) || /firebase:\w+:$/.test(before) ? code : this.standIn(code);
  }
  private standIn(code: string): string {
    return `torinao-${[...createHash("sha256").update(code).digest().subarray(0, 10)].map(byte => String.fromCharCode(97 + byte % 26)).join("")}`;
  }
  // What follows in such a link: words such as /reset/password stay, ids and numbers do not.
  private opens(path: string, rest: string): string {
    return path + rest.replace(/(^|[/?&=])([\w~.%-]{6,})(?=$|[/?&#])/g, (all, start: string, id: string) => {
      if (UUID.test(id)) { const other = this.standIn(id.toLowerCase()); this.swaps.set(id, other); this.removed++; return start + other; }
      return !/\d/.test(id) || /^oauth|%40|@|\.\w{2,5}$/i.test(id) || id.startsWith("torinao-") || /invit/i.test(path) && /^\d+$/.test(id) ? all : start + this.remove(id);
    });
  }
  // The value that belongs to a name. Outside JSON a name may also be part of a program, so a plain small word is only taken for a password.
  private belongs(name: string, value: string): string {
    const plain = name.trim().replace(/[\s:]+$/, "").replace(/\s+/g, "_"), kind = kindOf(plain);
    if (SECRET.test(plain)) return !value.trim() || NOT_ONE.test(value.trim()) || isLabel(plain, value) || letters(value) === letters(plain) || /^[a-z_-]{1,24}$/i.test(value) && !/pass|pwd/i.test(plain) ? value : this.remove(value);
    if (DOCUMENT.test(plain) && /\d{5}/.test(value) && value.length < 30) return this.remove(value);
    return kind && kind !== "security" ? this.numbers.named(kind, value) : value;
  }
  private labelled(source: string): string {
    if (source.length < 8 || !/[=:>,;\t]/.test(source) || !NAMED_HINT.test(source)) return source;
    return this.table(source)
      .replace(QUOTED, (_, open: string, name: string, middle: string, quote: string, value: string) => open + name + open + middle + quote + this.belongs(name, value) + quote)
      .replace(BARE, (all, quote: string, name: string, middle: string, value: string) => { const next = this.belongs(name, value); return /^\d+$/.test(next) ? quote + name + quote + middle + next : all; })
      .replace(ELEMENT, (_, start: string, name: string, value: string) => start + this.belongs(name, value))
      .replace(FIELD, tag => {
        const of = (name: string) => new RegExp(`\\s${name}\\s*=\\s*(["'])([^"']{0,400})\\1`, "i").exec(tag), type = of("type")?.[2].toLowerCase(), value = of("value") ?? of("content"); if (!value?.[2]) return tag;
        const name = type === "password" ? "password" : type === "tel" ? "phone" : ["name", "property", "id", "autocomplete"].map(part => of(part)?.[2] ?? "").find(part => SECRET.test(part) || kindOf(part)); if (!name) return tag;
        const at = value.index + value[0].indexOf(value[1]) + 1; return tag.slice(0, at) + this.belongs(name, value[2]) + tag.slice(at + value[2].length);
      })
      .replace(CELLS, (all, start: string, name: string, middle: string, value: string) => /^(the )?[\w /.'-]{2,40}:?$/i.test(name) && !/<(script|style|option|button|a|label|input)\b/i.test(middle) && /\d/.test(value) ? start + name + middle + this.belongs(name, value) : all)
      .replace(LINE_OF, (_, start: string, name: string, middle: string, value: string) => start + name + middle + this.belongs(name, value));
  }
  // A table as text: the first line says what is in each column.
  private table(source: string): string {
    const end = source.indexOf("\n"); if (end < 3 || end > 2000) return source;
    const head = source.slice(0, end).replace(/\r$/, ""), by = head.includes("\t") ? "\t" : head.includes(";") ? ";" : ",", names = head.split(by).map(name => name.trim().replace(/^"|"$/g, ""));
    if (names.length < 2 || !names.every(name => /^[\w .()/#-]{1,40}$/.test(name)) || !names.some(name => SECRET.test(name.replace(/\s+/g, "_")) || kindOf(name))) return source;
    const cell = new RegExp(`("(?:[^"]|"")*"|[^${by}]*)(${by}|$)`, "g");
    return source.slice(0, end + 1) + source.slice(end + 1).split("\n").map(line => {
      const whole = line.replace(/\r$/, ""); if (whole.length > 20_000) return line; let i = 0, out = "";
      for (const [, part, sep] of whole.matchAll(cell)) { if (i >= names.length) { if (part) return line; break; } const quoted = /^".*"$/s.test(part), inside = quoted ? part.slice(1, -1) : part; out += quoted ? `"${inside && this.belongs(names[i], inside)}"${sep}` : (part && this.belongs(names[i], part)) + sep; i++; if (!sep) break; }
      return i === names.length ? out + line.slice(whole.length) : line;
    }).join("\n");
  }
  // What someone typed into a field, where only the name of the field says what it is.
  typed(text: string, field: string): string { const kind = kindOf(field.replace(/^[#.]|^\[.*="?|"?\]$/g, "")); return kind ? this.numbers.named(kind, text) : this.text(text); }
  text(source: string): string {
    return source
      .replace(OPENS, (_, path: string, rest: string) => this.opens(path, rest))
      .replace(PRIVATE, (_, start: string, _kind: string, body: string, end: string) => `${start} ${this.remove(body.trim())} ${end}`)
      .replace(IN_LOGIN, (_, start: string, password: string) => start + this.remove(password))
      .replace(AUTH_HEADER, (_, prefix: string, value: string) => prefix + this.remove(value))
      .replace(IN_TEXT, (all, start: string, name: string, value: string) => {
        // Form fields can be percent-encoded, including the first field in a POST body.
        const field = name.replace(/%([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
        const kind = kindOf(field);
        // An invitation in an address, and the code that a link carries. code=US is a country.
        if (/^[?&]/.test(start) && /^(invite|invitation|code|ticket)([-_]?(code|id|key))?$/i.test(field) && /\d/.test(value) && value.length >= 6 && !/^\d+$/.test(value)) return start + this.remove(value);
        return SECRET.test(field) || /^x-(amz|goog)-/i.test(field) ? start + this.remove(value) : kind && kind !== "security" ? start + this.numbers.named(kind, value) : all;
      })
      .replace(/[\s\S]+/, all => this.labelled(all))
      .replace(KEYS, key => this.remove(key)).replace(SLASHED, key => jumpy(key.replace(/[+/]/g, "")) <= 3.3 ? this.remove(key) : key)
      .replace(/[\s\S]+/, all => this.numbers.text(all)).replace(EMAIL, (address, at: string) => this.email(address, at))
      .replace(PIECE, (piece, payload: string | undefined, at: number, whole: string) => payload !== undefined ? this.jwt(piece, payload) : (/^(base64-)?(eyJ|W3si)/.test(piece) ? this.wrapped(piece, false) : null) ?? (/[+/;,]/.test(piece) ? piece : this.code(piece, whole.slice(Math.max(0, at - 40), at))));
  }
  // Text that may hold JSON, such as an answer or something an app keeps in the browser. Some apps wrap it in base64 or in % codes.
  private wrapped(source: string, inSecret: boolean): string | null {
    const clean = (text: string) => { const value: unknown = JSON.parse(text); if (!value || typeof value !== "object") throw new Error(); return JSON.stringify(this.value(value, "", inSecret)); };
    try {
      if (/^\s*[[{]/.test(source)) return clean(source);
      if (/^%[57]B/i.test(source)) return encodeURIComponent(clean(decodeURIComponent(source)));
      const [, start, data] = /^(base64-)?((?:eyJ|W3si)[\w+/=-]+)$/.exec(source) ?? [];
      if (data) return (start ?? "") + Buffer.from(clean(Buffer.from(data, "base64").toString("utf8"))).toString(/[+/=]/.test(data) ? "base64" : "base64url");
    } catch { /* it only looked like JSON */ }
    return null;
  }
  // A message of a live connection. Socket.IO puts numbers and a room in front of its JSON.
  message(source: string): string { this.live = true; try { return this.said(source); } finally { this.live = false; } }
  private said(source: string): string {
    const [, start, rest] = /^(\d{1,8}(?:\/[^,[{]*,)?)([[{][\s\S]*)$/.exec(source) ?? [];
    if (rest) return start + this.json(rest);
    // STOMP, which writes its login like the headers of a request, and commands such as PASS.
    if (/^(CONNECT|STOMP)\r?\n/.test(source)) source = source.replace(/^([\w-]+):(.+)$/gm, (all, name: string, value: string) => SECRET.test(name) ? `${name}:${this.remove(value)}` : all);
    return this.json(source.replace(/^(PASS|AUTH|AUTHENTICATE) (\S.*)$/i, (_, word: string, value: string) => `${word} ${this.remove(value)}`));
  }
  // Data that is not marked as text. Returns it cleaned when it is text after all, as it is when nothing in it
  // looks private, and null when something does, because it cannot be taken out of a format nobody here can read.
  bytes(data: Buffer): Buffer | null {
    const text = data.toString("utf8");
    if (Buffer.from(text).equals(data) && !/[\0-\x08\x0e-\x1f]/.test(text)) return Buffer.from(this.json(text));
    const raw = data.toString("latin1");
    return new Cleaner().text(raw) === raw && ![...this.secrets].some(secret => raw.includes(secret)) ? data : null;
  }
  json(source: string): string {
    const whole = this.wrapped(source, false); if (whole !== null) return whole;
    const parts = source.split(BREAK);
    if (!parts.some(part => LINE.test(part))) return this.text(source);
    return parts.map((part, i) => { if (i % 2) return part; const [, start = "", rest] = LINE.exec(part) ?? [], clean = rest && this.wrapped(rest, false); return clean ? start + clean : this.text(part); }).join("");
  }
  // inSecret: this is part of something named like a secret, so anything that looks like a key is taken out as well.
  value(value: unknown, key = "", inSecret = false): unknown {
    // One in ten long ids would pass for a card.
    if (typeof value === "string" && /^\d{13,19}$/.test(value) && /(^|[-_])ids?$|Ids?$/.test(key) && !SECRET.test(key) && !kindOf(key)) return value;
    if (typeof value === "number" && Number.isSafeInteger(value) && value > 1e12 && /card|^number$/i.test(key) && !kindOf(key)) return Number(this.numbers.card(String(value)));
    if (typeof value === "string" && DOCUMENT.test(key) && /\d{5}/.test(value) && value.length < 30) return this.remove(value);
    const kind = typeof value === "string" && value || typeof value === "number" && Number.isSafeInteger(value) && value > 99 ? kindOf(key) : undefined;
    if (kind && kind !== "security" && !SECRET.test(key)) {
      const next = this.numbers.named(kind, String(value));
      if (next !== String(value)) return typeof value === "number" ? Number(next) : this.text(next);
    }
    if (typeof value === "number" && SECRET.test(key) && !(value < 1000 && /^(auth|pin)$/i.test(key))) return this.remove(String(value));
    if (typeof value === "string") {
      if (!value) return value;
      // auth: "required" is a setting, and pin: "top" a place.
      const named = SECRET.test(key) && !(/^(auth|pin)$/i.test(key) && /^[a-z]{1,14}$/i.test(value)) && !isLabel(key, value), inside = this.wrapped(value, named || inSecret);
      if (inside !== null) return inside;
      const bearer = /^(Bearer )?eyJ[\w-]+\.[\w-]+\.[\w-]*$/i.test(value);
      if (!bearer && (named || inSecret && RANDOM.test(value) && !KNOWN.test(value))) return this.remove(value);
      return this.live && /^(CONNECT|STOMP)\r?\n/.test(value) ? this.said(value) : this.text(value);
    }
    // The browser's database is read as ["o", name, value, name, value] when it holds more than plain JSON.
    if (Array.isArray(value) && value[0] === "o" && value.length % 2 && value.every((item, i) => i % 2 === 0 || typeof item === "string")) return value.map((item, i) => i % 2 || !i ? i ? this.text(item as string) : item : this.value(item, value[i - 1] as string, inSecret));
    if (this.live && Array.isArray(value) && value.length > 1 && typeof value[0] === "string" && SIGNS_IN.test(value[0])) return [value[0], ...value.slice(1).map(item => this.value(item, typeof item === "string" ? "password" : key, inSecret))];
    // Headers may also be a list of pairs: [["x-api-key", "..."], ["accept", "text/html"]].
    if (Array.isArray(value) && value.length && value.every(item => Array.isArray(item) && item.length === 2 && typeof item[0] === "string")) return (value as [string, unknown][]).map(pair => this.live && SIGNS_IN.test(pair[0]) ? this.value(pair, key, inSecret) : [this.value(pair[0], key, inSecret), this.value(pair[1], named(pair[0]) ?? (kindOf(pair[0]) ? pair[0] : key), inSecret)]);
    if (Array.isArray(value)) return value.map(item => this.value(item, key, inSecret));
    const call = this.live && value && typeof value === "object" ? value as Record<string, unknown> : {}, list = ["params", "arguments", "args"].find(name => Array.isArray(call[name]));
    const signsIn = list && ["method", "target", "event", "type", "action"].some(name => typeof call[name] === "string" && SIGNS_IN.test(call[name] as string));
    const object = signsIn ? { ...call, [list]: (call[list] as unknown[]).map(item => typeof item === "string" ? this.remove(item) : item) } : value;
    if (object && typeof object === "object") {
      const told = NAMES.map(name => (object as Record<string, unknown>)[name]).map(item => named(item) ?? (typeof item === "string" && kindOf(item) ? item : undefined)).find(Boolean);
      // A security code next to a card is its secret number. Next to a share it is only a name.
      // { phone: { value: "...", type: "home" } }
      const holds = /^(phone|card|account|pan|upi)$/.test(kindOf(key) ?? "") || /card$/i.test(key);
      const names = Object.keys(object), number = (object as Record<string, unknown>).number, pays = names.some(name => /card|expir|^exp([-_]|$)/i.test(name)) || /card/i.test(key) || number !== undefined && this.numbers.card(String(number)) !== String(number);
      return Object.fromEntries(Object.entries(object).map(([name, item]) => [this.text(name), this.value(item, told && VALUE.test(name) ? told : pays && kindOf(name) === "security" ? "cvc" : holds && PART.test(name) ? key : name, inSecret)]));
    }
    return value;
  }
  url(source: string): string {
    const url = new URL(source); url.username = url.password = ""; url.hash = "";
    for (const [name, value] of [...url.searchParams]) {
      const kind = kindOf(name), next = SECRET.test(name) || IN_ADDRESS.test(name) && !ordinary(name, value) ? this.remove(value) : kind && kind !== "security" ? this.numbers.named(kind, value) : this.text(value);
      if (next !== value) url.searchParams.set(name, next);
    }
    return this.text(url.href);
  }
  // The address of a request, both when it is saved and when the answer to it is looked up.
  request(source: string): string { return this.url(source).replace(CODE_IN_REQUEST, code => /^(base64-)?(eyJ|W3si)/.test(code) ? code : this.code(code, "")); }
}
