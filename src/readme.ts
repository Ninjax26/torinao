import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, posix, relative, resolve, sep } from "node:path";
import { variants, type Config, type Shot } from "./config.js";

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// GitHub shows the picture that matches the reader's own light or dark setting.
function html(shot: Shot, folder: string): string {
  const all = variants(shot);
  return shot.devices.map(device => {
    const own = all.filter(variant => variant.device === device), dark = own.find(variant => variant.theme === "dark"), main = own.find(variant => variant.theme === "light") ?? own[0];
    const alt = escape(shot.devices.length > 1 ? `${shot.alt} (${device})` : shot.alt), width = Math.min(main.size.width, device === "phone" ? 280 : device === "tablet" ? 480 : 900);
    const img = `<img alt="${alt}" src="${escape(posix.join(folder, main.file))}"${shot.selector ? "" : ` width="${width}"`}>`;
    return dark && main !== dark ? `<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="${escape(posix.join(folder, dark.file))}">\n  ${img}\n</picture>` : img;
  }).join("\n");
}

const START = (name: string) => `<!-- torinao:${name} -->`, END = "<!-- /torinao -->";

// absent holds pictures that do not exist yet, because taking them failed. A place for one of those is left as it is.
// Fills everything between <!-- torinao:home --> and <!-- /torinao -->. Nothing else is touched.
export function fill(source: string, config: Config, folder: string, absent = new Set<string>()): { text: string; used: string[]; unknown: string[] } {
  const used: string[] = [], unknown: string[] = [];
  // Examples inside code blocks are left alone.
  const parts = source.split(/(^(?:```|~~~)[\s\S]*?^(?:```|~~~)[^\S\n]*$)/m);
  const text = parts.map((part, i) => i % 2 ? part : part.replace(/<!-- torinao:([\w-]+) -->(?:(?!<!-- torinao:)[\s\S])*?<!-- \/torinao -->/g, (block, name: string) => {
    const shot = config.shots.find(item => item.name === name);
    if (!shot) { unknown.push(name); return block; }
    used.push(name);
    if (variants(shot).some(({ file }) => absent.has(file))) return block;
    const line = block.includes("\r\n") ? "\r\n" : "\n";
    return [START(name), html(shot, folder), END].join("\n").replace(/\n/g, line);
  })).join("");
  return { text, used, unknown };
}

export async function updateReadme(config: Config, root: string, write: boolean, absent?: Set<string>) {
  if (!config.readme) return null;
  const path = resolve(root, config.readme);
  const source = await readFile(path, "utf8").catch(() => null);
  if (source === null) return null;
  const folder = relative(dirname(path), join(root, config.out)).split(sep).join("/") || ".";
  const { text, used, unknown } = fill(source, config, folder, absent);
  if (write && text !== source) await writeFile(path, text);
  return { changed: text !== source, used, unknown };
}
