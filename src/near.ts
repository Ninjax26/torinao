// Helps after a mistake: finds what someone probably meant among what there is.
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// How many letters have to be added, left out, changed or swapped with the next to turn one word into the other.
function apart(a: string, b: string): number {
  let older: number[] = [], before = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(before[j] + 1, row[j - 1] + 1, before[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], older[j - 2] + 1);
    }
    older = before; before = row;
  }
  return before[b.length];
}

// 1 is the same, 0 has nothing in common. "Send invoice" is near "Send the invoice", "Send" and "Sned invoice".
export function likeness(wanted: string, item: string): number {
  const a = plain(wanted), b = plain(item);
  if (!a || !b) return 0;
  const spelled = 1 - apart(a.slice(0, 80), b.slice(0, 80)) / Math.max(Math.min(a.length, 80), Math.min(b.length, 80));
  const own = new Set(a.split(" ")), other = new Set(b.split(" ")), shared = [...own].filter(word => other.has(word)).length;
  return Math.max(spelled, 2 * shared / (own.size + other.size));
}

// The nearest first. Nothing is better than a wild guess, so what is not alike is left out.
export function near(wanted: string, items: Iterable<string>, most = 3): string[] {
  return [...new Set(items)].map(item => ({ item, like: likeness(wanted, item) })).filter(({ like }) => like >= .6)
    .sort((a, b) => b.like - a.like).slice(0, most).map(({ item }) => item);
}

const quoted = (items: string[]) => items.map(item => `"${item}"`).join(" or ");
export const didYouMean = (wanted: string, items: Iterable<string>, most = 1): string => {
  const found = near(wanted, items, most);
  return found.length ? ` Did you mean ${quoted(found)}?` : "";
};

const PRESSED = "button|link|tab|menuitem|menuitemcheckbox|menuitemradio|checkbox|radio|switch|option", FILLED = "textbox|searchbox|combobox|listbox|spinbutton|slider";
// The names of the buttons, links or fields in Playwright's outline of a page, which has lines such as
//   - button "Send invoice" [disabled]
//   - 'link "Help: start here"':
// What someone typed into a field comes after its name there, and is never read.
export function namesIn(outline: string, fields: boolean): string[] {
  const line = new RegExp(`^\\s*- ('?)(?:${fields ? FILLED : PRESSED}) ("(?:[^"\\\\]|\\\\.)*")`), names = new Set<string>();
  for (const text of outline.split("\n")) {
    const [, quote, name] = line.exec(text) ?? []; if (!name) continue;
    try { const words = String(JSON.parse(quote ? name.replaceAll("''", "'") : name)).trim(); if (words && words.length <= 80) names.add(words); } catch { /* not a name after all */ }
  }
  return [...names];
}

// Says which names are on the page: the nearest ones, or the first few when none is near.
export function onThePage(target: string, outline: string, fields: boolean): string {
  const names = namesIn(outline, fields), meant = didYouMean(target, names, 2); if (meant) return meant;
  return names.length ? ` The ${fields ? "fields" : "buttons and links"} there are: ${names.slice(0, 6).map(name => `"${name}"`).join(", ")}${names.length > 6 ? ` and ${names.length - 6} more` : ""}.` : "";
}
