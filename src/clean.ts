// Saved answers end up in a repository, so everything that could open an account is taken out first.
const SECRET = /pass(word|wd|phrase)$|secret|token$|jwt$|api[-_]?key$|private[-_]?key$|^authorization$|cookies?$|credentials?$|signature$|^(sig|otp|cvv|ssn)$|session[-_]?id$/i;
// One long word of mixed letters and digits, which is how keys look and names do not.
const RANDOM = /^(?=.*\d)(?=.*[a-z])[\w+/=.~-]{16,}$/i, KNOWN = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$|^\d{4}-\d\d-\d\dT|^https?:|@/i;
// In an address, these belong to a sign-in that is being finished.
const IN_ADDRESS = /^(code|state|nonce|key)$|^x-(amz|goog)-/i;
const JWT = /\beyJ[\w-]{6,}\.([\w-]+)\.[\w-]*/g;
const KEYS = /\b(sk|pk|rk)[-_][\w-]{16,}|\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{30,}|\bxox[abprs]-[\w-]{10,}|\bya29\.[\w-]{20,}|\bglpat-[\w-]{16,}/g;
const EMAIL = /\b[\w.+-]+(@|%40)[\w-]+(?:\.[\w-]+)+\b/g;
export const REMOVED = "removed-by-torinao";

export class Cleaner {
  private people = new Map<string, string>();
  private secrets = new Set<string>();
  removed = 0;

  // Remembers a secret, so that sweep() finds it wherever else it turns up.
  secret(value: string) { if (value.length >= 10 && !value.includes(REMOVED)) this.secrets.add(value); }
  private remove(value: string): string { if (value.includes(REMOVED)) return value; this.secret(value); this.removed++; return REMOVED; }
  // The last look at a finished file.
  sweep(source: string): string {
    for (const secret of [...this.secrets].sort((a, b) => b.length - a.length)) for (const form of new Set([secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)])) {
      if (source.includes(form)) { source = source.replaceAll(form, REMOVED); this.removed++; }
    }
    return this.text(source);
  }

  private email(address: string, at: string): string {
    const key = address.toLowerCase().replace("%40", "@");
    if (key.endsWith("@example.com")) return address;
    if (!this.people.has(key)) this.people.set(key, `person${this.people.size + 1}`);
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
  text(source: string): string {
    return source.replace(JWT, (token, payload: string) => this.jwt(token, payload)).replace(KEYS, key => this.remove(key)).replace(EMAIL, (address, at: string) => this.email(address, at));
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
  json(source: string): string { return this.wrapped(source, false) ?? this.text(source); }
  // inSecret: this is part of something named like a secret, so anything that looks like a key is taken out as well.
  value(value: unknown, key = "", inSecret = false): unknown {
    if (typeof value === "string") {
      if (!value) return value;
      const named = SECRET.test(key), inside = this.wrapped(value, named || inSecret);
      if (inside !== null) return inside;
      const bearer = /^(Bearer )?eyJ[\w-]+\.[\w-]+\.[\w-]*$/i.test(value);
      if (!bearer && (named || inSecret && RANDOM.test(value) && !KNOWN.test(value))) return this.remove(value);
      return this.text(value);
    }
    if (Array.isArray(value)) return value.map(item => this.value(item, key, inSecret));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, item]) => [this.text(name), this.value(item, name, inSecret)]));
    return value;
  }
  url(source: string): string {
    const url = new URL(source); url.username = url.password = ""; url.hash = "";
    for (const [name, value] of [...url.searchParams]) {
      const next = SECRET.test(name) || IN_ADDRESS.test(name) ? this.remove(value) : this.text(value);
      if (next !== value) url.searchParams.set(name, next);
    }
    return this.text(url.href);
  }
}
