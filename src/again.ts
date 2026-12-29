import { rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { loadAnswers, type Saved } from "./answers.js";
import { Cleaner } from "./clean.js";
import { ConfigError, type Config } from "./config.js";
import { didYouMean } from "./near.js";

const text = (saved: Saved) => JSON.stringify(saved, null, 1) + "\n";
const OWN_FORMAT = /octet-stream|protobuf|msgpack|messagepack|cbor|grpc/;

// Cleaning writes JSON anew, without the spaces the server sent. That alone is no reason to change a file or to warn anyone.
const plain = (text: string): string => {
  const one = (part: string) => { try { return JSON.stringify(JSON.parse(part, (_, value) => typeof value === "string" && /^\s*[[{]/.test(value) ? plain(value) : value)); } catch { return part; } }, whole = one(text);
  return whole !== text || !/\n/.test(text) ? whole : text.split("\n").map(line => { const [, start, rest] = /^(\s*(?:data:)?\s*)(.*)$/s.exec(line)!; return start.trim() + one(rest); }).join("\n");
};
const unless = (before: string, after: string) => before === after || plain(before) === plain(after) ? before : after;

// Cleans a recording with the rules of today, because newer versions find more. places says where something changed, never what it was.
export function cleanAgain(saved: Saved): { file: string; places: string[] } {
  // New stand-ins for people go on after the ones that are already in the file.
  const before = text(saved), cleaner = new Cleaner(Math.max(0, ...[...before.matchAll(/\bperson(\d{1,6})(?:@|%40)example\.com/g)].map(([, number]) => Number(number))));
  const kept = (items: Saved["local"]) => items.map(({ name, value }) => ({ name, value: unless(value, String(cleaner.value(value, name))) }));
  // What is in a format of its own is only kept when nothing in it looks private.
  const bytes = (body: string) => cleaner.bytes(Buffer.from(body, "base64"))?.toString("base64") ?? "";
  const next: Saved = {
    ...saved, local: kept(saved.local), session: kept(saved.session), cookies: kept(saved.cookies),
    ...(saved.databases ? { databases: cleaner.value(saved.databases) as unknown[] } : {}),
    answers: saved.answers.map(answer => ({
      ...answer, url: cleaner.request(answer.url), ...(answer.ask === undefined ? {} : { ask: unless(answer.ask, cleaner.json(answer.ask)) }),
      body: !answer.binary ? unless(answer.body, cleaner.json(answer.body)) : OWN_FORMAT.test(answer.type) ? bytes(answer.body) : answer.body,
    })),
    ...(saved.sockets ? { sockets: saved.sockets.map(socket => ({ ...socket, url: cleaner.request(socket.url), messages: socket.messages.map(message => ({ ...message, text: message.binary ? bytes(message.text) : unless(message.text, cleaner.message(message.text)) })) })) } : {}),
  };
  // The same secret may also be somewhere it was not named as one.
  const file = cleaner.sweep(text(next));
  if (file === before) return { file, places: [] };
  const after = JSON.parse(file) as Saved, places = new Set<string>(), differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  // The address is taken from the cleaned file, since the old one may hold a secret.
  after.answers.forEach((answer, i) => { if (differs(answer, saved.answers[i])) places.add(`${answer.method} ${new URL(answer.url).pathname}`); });
  after.sockets?.forEach((socket, i) => { if (differs(socket, saved.sockets![i])) places.add(`LIVE ${new URL(socket.url).pathname}`); });
  for (const part of ["local", "session", "cookies"] as const) after[part].forEach((item, i) => { if (differs(item, saved[part][i])) places.add(`KEPT IN THE BROWSER ${item.name}`); });
  if (differs(after.databases, saved.databases)) places.add("KEPT IN THE BROWSER, in a database");
  return { file, places: [...places] };
}

export async function cleanFiles(root: string, config: Config, name: string | undefined, say: (text: string) => void): Promise<void> {
  const recorded = config.shots.filter(shot => shot.answers), names = recorded.map(shot => shot.name);
  if (!recorded.length) throw new ConfigError("shots.yml has no recording, so there is nothing to clean.");
  if (name && !names.includes(name)) throw new ConfigError(`shots.yml has no recording called "${name}".${didYouMean(name, names) || ` There are: ${names.join(", ")}`}`);
  const files = [...new Set(recorded.filter(shot => !name || shot.name === name).map(shot => shot.answers!))]; let changed = 0;
  for (const path of files) {
    const full = resolve(root, path), { file, places } = cleanAgain(await loadAnswers(full));
    if (!places.length) { say(`${path}: nothing more to take out.`); continue; }
    await writeFile(`${full}.tmp`, file); await rename(`${full}.tmp`, full); changed++;
    say(`${path}: cleaned in ${places.length} ${places.length === 1 ? "place" : "places"}:`);
    for (const place of places.slice(0, 12)) say(`  ${place}`);
    if (places.length > 12) say(`  and ${places.length - 12} more`);
  }
  if (!changed) return;
  say("\n  Words that you had put back by hand may be gone again. Compare with: git diff");
  say("If the old file was ever pushed, it is still in the history. Change every password and key that was in it.");
  say(`Then film it again: torinao${files.length === 1 ? ` run ${name ?? names[0]}` : ""}`);
}
