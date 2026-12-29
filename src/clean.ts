import { createHash } from "node:crypto";

// Saved answers end up in a repository, so everything that could open an account is taken out first.
const SECRET = /pass(word|wd|phrase|code)([-_]?(hash|salt))?$|pwd$|access[-_]?key([-_]?id)?$|^(auth|pin)$|secret|token$|jwt$|bearer$|api[-_]?key$|private[-_]?key$|^authorization$|cookies?$|credentials?$|signature$|csrf|xsrf|^(sig|sid|otp|cvv|ssn)$|\.sid$|session[-_]?id$|(recovery|backup|verification|one[-_]?time)[-_]?codes?$|mnemonic$|(seed|recovery)[-_]?phrase$/i;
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
// A password inside an address, such as postgres://app:password@db/main, and a private key written out in full.
const IN_LOGIN = /(\b[a-z][a-z\d+.-]{0,20}:\/\/[^\s:@/?#"'<>\\]*:)([^\s@/?#"'<>\\]+)(?=@)/gi, PRIVATE = /(-----BEGIN ([A-Z ]*PRIVATE KEY(?: BLOCK)?)-----)([\s\S]{0,20000}?)(-----END \2-----)/g;
// Settings and headers are often lists of { key: "api_token", value: "..." }, where only the first half says what the second is.
const NAMES = ["key", "name", "field", "header"], VALUE = /^val(ue)?$/i;
const IN_TEXT = /((?:^|[?&#;])([\w.%-]+)=)([^&\s"'<>#\\]+)/gm;
const AUTH_HEADER = /(\bAuthorization:[ \t]*(?:Bearer|Basic)[ \t]+)([^\s"',;<>\\]+)/gi;
const EMAIL = /\b(?:[\w.+-]|%2B){1,64}(@|%40)[\w-]+(?:\.[\w-]+)+\b/g;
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
  // people: how many stand-ins for people there are already.
  constructor(private readonly before = 0) {}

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
    return source;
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
    if (!isCode(code) || /firebase:\w+:$/.test(before)) return code;
    return `torinao-${[...createHash("sha256").update(code).digest().subarray(0, 10)].map(byte => String.fromCharCode(97 + byte % 26)).join("")}`;
  }
  text(source: string): string {
    return source
      .replace(PRIVATE, (_, start: string, _kind: string, body: string, end: string) => `${start} ${this.remove(body.trim())} ${end}`)
      .replace(IN_LOGIN, (_, start: string, password: string) => start + this.remove(password))
      .replace(AUTH_HEADER, (_, prefix: string, value: string) => prefix + this.remove(value))
      .replace(IN_TEXT, (all, start: string, name: string, value: string) => {
        // Form fields can be percent-encoded, including the first field in a POST body.
        const field = name.replace(/%([\da-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
        return SECRET.test(field) || /^x-(amz|goog)-/i.test(field) ? start + this.remove(value) : all;
      })
      .replace(KEYS, key => this.remove(key)).replace(EMAIL, (address, at: string) => this.email(address, at))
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
    if (Array.isArray(value) && value.length && value.every(item => Array.isArray(item) && item.length === 2 && typeof item[0] === "string")) return (value as [string, unknown][]).map(pair => this.live && SIGNS_IN.test(pair[0]) ? this.value(pair, key, inSecret) : [this.value(pair[0], key, inSecret), this.value(pair[1], named(pair[0]) ?? key, inSecret)]);
    if (Array.isArray(value)) return value.map(item => this.value(item, key, inSecret));
    const call = this.live && value && typeof value === "object" ? value as Record<string, unknown> : {}, list = ["params", "arguments", "args"].find(name => Array.isArray(call[name]));
    const signsIn = list && ["method", "target", "event", "type", "action"].some(name => typeof call[name] === "string" && SIGNS_IN.test(call[name] as string));
    const object = signsIn ? { ...call, [list]: (call[list] as unknown[]).map(item => typeof item === "string" ? this.remove(item) : item) } : value;
    if (object && typeof object === "object") {
      const told = NAMES.map(name => (object as Record<string, unknown>)[name]).map(named).find(Boolean);
      return Object.fromEntries(Object.entries(object).map(([name, item]) => [this.text(name), this.value(item, told && VALUE.test(name) ? told : name, inSecret)]));
    }
    return value;
  }
  url(source: string): string {
    const url = new URL(source); url.username = url.password = ""; url.hash = "";
    for (const [name, value] of [...url.searchParams]) {
      const next = SECRET.test(name) || IN_ADDRESS.test(name) && !ordinary(name, value) ? this.remove(value) : this.text(value);
      if (next !== value) url.searchParams.set(name, next);
    }
    return this.text(url.href);
  }
  // The address of a request, both when it is saved and when the answer to it is looked up.
  request(source: string): string { return this.url(source).replace(CODE_IN_REQUEST, code => /^(base64-)?(eyJ|W3si)/.test(code) ? code : this.code(code, "")); }
}
