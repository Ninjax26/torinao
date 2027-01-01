// Phone numbers, cards and bank accounts. There are so few of them that a scrambled one could be tried out until it fits, so each
// gets a neutral stand-in by turn, like person1@example.com. It has the same length and shape, and passes the checks of a form.

export type Kind = "phone" | "card" | "account" | "cvc" | "security" | "pan" | "upi";
const KINDS: [Kind, RegExp][] = [
  // In India, PAN is the number on a tax card. Elsewhere it is the number of a bank card, so its shape decides.
  ["pan", /^pan$|(^|[-_])pan[-_]?(number|num|no|card)$/i],
  ["upi", /(^|[-_])(upi|vpa)([-_]?(id|address|handle))?$/i],
  ["card", /(card|credit|debit|^cc|[-_]cc)[-_]?(number|num|nr|no)$|^cc$/i],
  ["cvc", /(^|card|[-_])(cvc|cvv2|cvc2|cvn|csc)([-_]?(code|number))?$|card[-_]?(security[-_]?)?code$/i],
  ["security", /security[-_]?(code|number)$/i],
  ["phone", /(phone|mobile|whatsapp|msisdn|handy|landline)s?([-_]?((number|num|nr|no|e164)s?|\d))?$|(^|[-_])(tel|fax|cell|sms)([-_]?(number|num|nr|no))?$|contact[-_]?(number|num|no)s?$|caller[-_]?id$/i],
  ["account", /(account|acct|routing|bank|a\/c)[-_]?(number|num|nr|no)s?$|(^|[-_])acc?[-_]?(number|num|no)$|(bank|beneficiary)[-_]?(account|acct|acc)$|^iban$|[-_]iban$|sort[-_]?code$/i],
];
// What a field or a value is called: card_number, phoneNumber, "Card number", "Mobile no. (optional)".
export const kindOf = (name: string): Kind | undefined => {
  const plain = name.trim().replace(/\s*\([^)]*\)\s*$/, "").replace(/[\s.:*]+$/, "").replace(/\s+/g, "_");
  return KINDS.find(([, names]) => names.test(plain))?.[0];
};

const digitsOf = (text: string) => text.replace(/%[\da-f]{2}/gi, "").replace(/\D/g, "");
// Puts other digits into the same text. Spaces, dashes and codes such as %2B stay where they are.
const fill = (text: string, digits: string) => { let i = 0; return text.split(/(%[\da-f]{2})/i).map((part, at) => at % 2 ? part : part.replace(/\d/g, () => digits[i++])).join(""); };
const luhn = (digits: string) => [...digits].reverse().reduce((sum, digit, i) => { const n = Number(digit) * (i % 2 ? 2 : 1); return sum + (n > 9 ? n - 9 : n); }, 0) % 10;
const isCard = (digits: string) => luhn(digits) === 0 && /^(4(\d{12}|\d{15}|\d{18})|(5[1-5]|2[2-7]|35|6\d|81|82)\d{14}|3[47]\d{13}|3[068]\d{12})$/.test(digits);
// The last digit of an Aadhaar number checks the others.
const verhoeff = (digits: string) => [...digits].reverse().reduce((check, digit, i) => {
  let now = Number(digit); for (let turn = i % 8; turn > 0; turn--) now = [1, 5, 7, 6, 2, 8, 3, 0, 9, 4][now]!;
  return check < 5 ? now < 5 ? (check + now) % 5 : 5 + (check + now) % 5 : now < 5 ? 5 + (check - now + 5) % 5 : (check - now + 5) % 5;
}, 0) === 0;
const mod97 = (text: string) => [...text].reduce((rest, letter) => Number(`${rest}${parseInt(letter, 36)}`) % 97, 0);
const isIban = (text: string) => /^[A-Z]{2}\d{2}[A-Z\d]{11,30}$/.test(text) && mod97(text.slice(4) + text.slice(0, 4)) === 1;
// The cards that payment services publish for trying things out, and the stand-ins themselves.
const TRIED = /^(4242424242424242|4111111111111111|4000000\d+|5555555555554444|378282246310005)$/, OWN_PHONE = /^2*555\d{4}$/, OWN_IBAN = /^[A-Z]{2}\d{2}0{5,}[1-9]\d{2,3}$/;

const CARD = /(?<![\w.%+/-])(?:\d{4}([ -])\d{4}\1\d{4}\1\d{4}|\d{4}([ -])\d{6}\2\d{4,5}|\d{13,19})(?![\w%-]|\.\d)/g;
const IBAN = /(?<![\w%])[A-Z]{2}\d{2}(?: ?[A-Z\d]{4}){2,7}(?: ?[A-Z\d]{1,3})?(?![\w%])/g;
// Only shapes that hardly anything else has: +91 98765 43210, (202) 555-0147, 415.555.2671, 98765 43210, 06 12 34 56 78. Ten digits in
// a row may be a time or an order, so they need a word in front that says it is a phone.
const SHAPES = [String.raw`\+\d(?:[ ().-]{0,2}\d){7,14}`, String.raw`\(\d{2,4}\) ?\d{3,5}[ -]\d{4}`, String.raw`\d{3}([.-])\d{3}\1\d{4}`, String.raw`[6-9]\d{4}[ -]\d{5}`, String.raw`0[6-9]\d{9}`, String.raw`(?:00|0)?91[ -]?[6-9]\d{4}[ -]?\d{5}(?<=[ -]\d+)`, String.raw`00[1-9](?=(?:[ -]?\d){8})\d?(?:[ -]\d{2,5}){2,4}`, String.raw`0\d(?:[ .]\d\d){4}`, String.raw`0\d{2,4}[ -]\d{6,8}`, String.raw`0\d{1,3}([ -])\d{3,4}\2\d{3,4}`];
const PHONE = new RegExp(String.raw`(?<![\w.+%/-]|\d )(?:${SHAPES.join("|")})(?![\w%-]|\.\d)`, "g");
const CALLED = /(\b(?:call|phone|tel|telephone|mobile|mob|cell|whatsapp|sms|text|ring|ph|contact|helpline)\b[^\d\n"<>]{0,24}?)(?!(?:19|20)\d\d[-.]\d\d[-.]\d\d)(\+?\(?\d(?:[ ().-]{0,2}\d){7,14})(?![\w%-]|\.\d)/gi;
// The same for a bank account, a card code and an Aadhaar number, which are only digits.
const WORDED = /(\b(a\/c|acct|account|cvv|cvc|aadha+r)\b\.?(?: ?(?:number|num|no|code|is|id)\b)?[ .:#-]{0,4}?)(?!(?:19|20)\d\d-\d\d-\d\d)(\d(?:[ -]?\d){2,17})(?![\w%-]|\.\d)/gi;
const AADHAAR = /(?<![\w.%+/-]|\d )[2-9]\d{3}([ -])\d{4}\1\d{4}(?![\w%-]|\.\d| \d)/g;
// The fourth letter says whose it is: P a person, C a company.
const PAN = /(?<![\w%/-])[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z](?![\w%-])/g, AS_PAN = /^[A-Z]{5}\d{4}[A-Z]$/i, OWN_PAN = /^AAAPA\d{4}A$/;
// Like an email, but with the name of a payment app after the @ and no dot.
const UPI = /(?<![\w.%+:/-])[\w.-]{2,64}@(?:ok(?:axis|sbi|icici|hdfc|hdfcbank)|pt(?:yes|axis|sbi|hdfc)|wa(?:axis|sbi|icici|hdfcbank)|ybl|ibl|axl|upi|paytm|y?apl|rapl|axisbank|hdfcbank|icici|sbi|kotak|airtel|freecharge|jupiteraxis|fam)(?![\w.-]*\w)/gi;
const SSN = /(\b(?:ssn|social security(?: (?:number|num|no))?)\b\.?(?: is)?[ .:#-]{0,4}?)(\d{3}-\d\d-\d{4}|\d{9})(?![\w-])/gi;
// The link that opens a chat with a number, and the tax number of a company, which holds the PAN of its owner.
const CHAT = /(\bwa\.me\/\+?)(\d{8,15})(?!\d)/gi, GSTIN = /(?<!\w)(\d\d)([A-Z]{5}\d{4}[A-Z])(?=[1-9A-Z]Z[\dA-Z](?!\w))/g;
// Any numbers in a field that holds phones, such as "9876543210 (home), 9123456780".
const EACH = /\+?\(?\d(?:[ ().-]{0,2}\d){6,14}(?!\d)/g;
const AS_PHONE = /^(\+|%2B)?[\d(](?:[\d\s().\/+-]|%2[0389])*$/i;

export class Numbers {
  private turns = new Map<string, number>();
  // What to look for in the finished file, and the digits or letters to put there.
  private found = new Map<string, { look: RegExp; put: (text: string) => string }>();
  // Called for each one that was replaced.
  constructor(private next: number, private readonly count: () => void) {}

  // The first free turn after those that are already in a file.
  static after(text: string): number {
    const close = text.replace(/(?<=\d)[ ().-]+(?=\d)/g, "");
    return Math.max(99, ...[...close.matchAll(/(?<!\d)2*555(\d{4})(?!\d)|(?<!\d)40{6,}(\d{3,4})\d(?!\d)|[A-Z]{2}\d{2}0{5,}([1-9]\d{2,3})(?!\d)|AAAPA(\d{4})A|payee(\d+)@upi/g)].map(match => Number(match.slice(1).find(Boolean)))) + 1;
  }
  private turn(key: string): number { let turn = this.turns.get(key); if (turn === undefined) this.turns.set(key, turn = this.next++); return turn; }

  phone(text: string, atLeast = 7): string {
    const digits = digitsOf(text);
    if (!AS_PHONE.test(text) || digits.length < atLeast || digits.length > 18 || OWN_PHONE.test(digits) || /^(\d)\1+$/.test(digits)) return text;
    // With and without the code of its country, it is the same number.
    const own = digits.slice(-9), digitsNow = (length: number) => `555${String(this.turn(own)).padStart(4, "0")}`.padStart(length, "2").slice(-length);
    this.count();
    if (digits.length >= 9) this.found.set(own, { look: new RegExp(`(?<![\\d.])\\+?(?:\\d[ ().-]{0,2}){0,6}${[...own].join("[ ().-]{0,2}")}(?!\\d)`, "g"), put: match => fill(match, digitsNow(digitsOf(match).length)) });
    return fill(text, digitsNow(digits.length));
  }
  card(text: string, sure = false): string {
    const digits = digitsOf(text);
    if (digits.length < 12 || digits.length > 19 || OWN_PHONE.test(digits) || /^(\d)\1+$/.test(digits) || TRIED.test(digits) || !sure && !isCard(digits)) return text;
    const turn = String(this.turn(digits)), open = `4${turn.padStart(digits.length - 2, "0")}`, now = open + (10 - luhn(`${open}0`)) % 10;
    this.count(); this.found.set(digits, { look: new RegExp(`(?<![\\d.])${[...digits].join("[ -]?")}(?!\\d)`, "g"), put: match => fill(match, now) });
    return fill(text, now);
  }
  iban(text: string): string {
    const plain = text.replace(/ /g, "");
    if (!isIban(plain) || OWN_IBAN.test(plain)) return text;
    const body = String(this.turn(plain)).padStart(plain.length - 4, "0"), now = plain.slice(0, 2) + String(98 - mod97(`${body}${plain.slice(0, 2)}00`)).padStart(2, "0") + body;
    const put = (match: string) => { let i = 0; return match.replace(/\S/g, () => now[i++]); };
    this.count(); this.found.set(plain, { look: new RegExp(`(?<!\\w)${[...plain].join(" ?")}(?!\\w)`, "g"), put });
    return put(text);
  }
  // These have letters, so they get a stand-in in the same form and not only other digits.
  private other(text: string, now: string): string {
    this.count(); this.found.set(text, { look: new RegExp(`(?<![\\w.-])${text.replace(/[.-]/g, "\\$&")}(?![\\w-])`, "g"), put: () => now });
    return now;
  }
  // No such number starts with three zeros, so this one is nobody's.
  private ssn(text: string): string { return /^000/.test(text) ? text : this.other(text, fill(text, `000${String(this.turn(digitsOf(text))).padStart(6, "0").slice(-6)}`)); }
  pan(text: string): string { return !AS_PAN.test(text) || OWN_PAN.test(text) ? text : this.other(text, `AAAPA${String(this.turn(text.toUpperCase())).padStart(4, "0").slice(-4)}A`); }
  upi(text: string): string { return !/^[\w.-]+@[a-z][a-z\d]*$/i.test(text) || /^payee\d+@upi$/.test(text) ? text : this.other(text, `payee${this.turn(text.toLowerCase())}@upi`); }
  // Numbers that give themselves away in the middle of other text.
  text(source: string): string { return source.replace(IBAN, match => this.iban(match)).replace(CARD, match => this.card(match)).replace(PHONE, match => this.phone(match, 8)).replace(CALLED, (_, before: string, match: string) => before + this.phone(match, 8))
    .replace(AADHAAR, match => verhoeff(digitsOf(match)) ? this.phone(match) : match).replace(PAN, match => this.pan(match)).replace(UPI, match => this.upi(match))
    .replace(GSTIN, (_, state: string, pan: string) => state + this.pan(pan)).replace(CHAT, (_, before: string, match: string) => before + this.phone(match, 8))
    .replace(SSN, (_, before: string, match: string) => before + this.ssn(match)).replace(WORDED, (all, before: string, word: string, match: string) => /^cv/i.test(word) ? /^\d{3,4}$/.test(match) ? before + this.named("cvc", match) : all : before + this.phone(match, 9)); }
  // A value whose name says what it is.
  named(kind: Kind, value: string): string {
    if (kind === "cvc" || kind === "security") return /^\d{3,4}$/.test(value) ? "1234".slice(0, value.length) : value;
    if (kind === "upi") return this.upi(value.trim());
    if (kind === "pan" && AS_PAN.test(value.trim())) return this.pan(value.trim());
    if (kind === "card" || kind === "pan") return /^(?:\d(?:[ +-]|%20)*){12,19}$/.test(value.trim()) ? this.card(value, true) : this.text(value);
    if (kind === "account") { const iban = this.iban(value.trim()); return iban !== value.trim() ? iban : /^\d\d-\d\d-\d\d$/.test(value) ? "00-00-00" : this.phone(value, 8); }
    const whole = this.phone(value); return whole !== value ? whole : value.replace(EACH, match => /^(19|20)\d\d-\d\d-\d\d/.test(match) ? match : this.phone(match));
  }
  // The last look at a finished file: the same number may also be somewhere it was not named as one.
  sweep(source: string): string { for (const { look, put } of this.found.values()) source = source.replace(look, put); return source; }
}
