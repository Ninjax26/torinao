import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { didYouMean } from "./near.js";

export type Shot = {
  name: string;
  page: string;
  alt: string;
  themes: Theme[];
  devices: Device[];
  viewport?: Size;
  selector?: string;
  fullPage: boolean;
  hide: string[];
  redact: string[];
  // A file made by torinao record. The app gets its answers from it instead of from a server.
  answers?: string;
  // The shot is taken after signing in with the steps under login.
  login: boolean;
  // A step whose words fit more than one thing on the page is a mistake.
  strict: boolean;
  // With steps, the shot is a short film instead of a picture.
  steps?: Step[];
  format: Format;
  zoom: boolean;
  width?: number;
};
export type Format = "gif" | "webp";
export type Step =
  | { kind: "click"; target: string } | { kind: "hover"; target: string } | { kind: "scroll"; target: string }
  | { kind: "type"; target: string; text: string }
  | { kind: "choose"; target: string; option: string }
  | { kind: "upload"; target: string; file: string }
  | { kind: "press"; key: string }
  | { kind: "wait"; for: string | number };
export type Theme = "light" | "dark";
export type Size = { width: number; height: number };
export const DEVICES = { desktop: { width: 1280, height: 800 }, tablet: { width: 820, height: 1180 }, phone: { width: 390, height: 844 } };
export type Device = keyof typeof DEVICES;
export type Config = {
  start?: string;
  url: string;
  out: string;
  readme: string | null;
  scale: number;
  date: string;
  localStorage: Record<string, string>;
  tolerance: number;
  // How many pictures are taken at the same time. Without it, as many as the computer has room for, up to four.
  atOnce?: number;
  // How to sign in with a test account, for pages that a server makes only then.
  login?: { page: string; steps: Step[] };
  // For live demos: the visitor gets a link to more, and one to torinao unless credit is false.
  demo: { link?: string; text?: string; credit: boolean };
  shots: Shot[];
};

// Mistakes in shots.yml are reported in plain words, with the shot they belong to.
export class ConfigError extends Error {}

const TOP = ["start", "url", "out", "scale", "date", "localStorage", "tolerance", "atOnce", "themes", "devices", "viewport", "hide", "redact", "answers", "login", "readme", "demo", "strict", "shots"];
const SHOT = ["name", "page", "alt", "themes", "devices", "viewport", "selector", "fullPage", "hide", "redact", "answers", "login", "steps", "strict", "format", "zoom", "width"];

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);

function known(raw: Raw, allowed: string[], where: string) {
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) throw new ConfigError(`${where}: unknown setting "${key}".${didYouMean(key, allowed)} Known settings: ${allowed.join(", ")}.`);
  }
}
function text(value: unknown, where: string): string {
  // YAML reads 2024, 1.50 and true as something other than text, and would change 1.50 to 1.5.
  if (["number", "boolean"].includes(typeof value) || value instanceof Date) throw new ConfigError(`${where} must be text. Put quotes around it, such as "2024".`);
  if (typeof value !== "string" || !value.trim()) throw new ConfigError(`${where} must be text.`);
  return value;
}
function number(value: unknown, where: string, min: number, max: number): number {
  if (typeof value !== "number" || !(value >= min && value <= max)) throw new ConfigError(`${where} must be a number from ${min} to ${max}.`);
  return value;
}
function list(value: unknown, where: string): string[] {
  if (!Array.isArray(value)) throw new ConfigError(`${where} must be a list.`);
  return value.map((item, i) => text(item, `${where} item ${i + 1}`));
}
function steps(value: unknown, where: string): Step[] {
  if (!Array.isArray(value) || !value.length) throw new ConfigError(`${where} must be a list with at least one step.`);
  return value.map((item, i): Step => {
    const at = `${where} ${i + 1}`;
    if (!isObject(item) || Object.keys(item).length !== 1) throw new ConfigError(`${at} must be one action, such as click: "Sign in".`);
    const [kind, what] = Object.entries(item)[0];
    if (kind === "click" || kind === "hover" || kind === "scroll") return { kind, target: text(what, `${at}: ${kind}`) } as Step;
    if (kind === "press") return { kind, key: text(what, `${at}: press`) };
    if (kind === "wait") return { kind, for: typeof what === "number" ? number(what, `${at}: wait`, 1, 10_000) : text(what, `${at}: wait`) };
    if (kind === "type") {
      if (!isObject(what)) throw new ConfigError(`${at}: type needs into and text, such as type: { into: "Email", text: "me@example.com" }.`);
      known(what, ["into", "text"], `${at}: type`);
      // An empty string clears the field; whitespace can also be meaningful to the app.
      return { kind, target: text(what.into, `${at}: into`), text: typeof what.text === "string" ? what.text : text(what.text, `${at}: text`) };
    }
    if (kind === "choose" || kind === "upload") {
      const [a, b] = kind === "choose" ? ["from", "option"] : ["into", "file"];
      if (!isObject(what)) throw new ConfigError(`${at}: ${kind} needs ${a} and ${b}.`);
      known(what, [a, b], `${at}: ${kind}`);
      const target = text(what[a], `${at}: ${a}`), other = text(what[b], `${at}: ${b}`);
      return kind === "choose" ? { kind, target, option: other } : { kind, target, file: other };
    }
    throw new ConfigError(`${at}: "${kind}" is not an action.${didYouMean(kind, ["click", "type", "choose", "upload", "press", "hover", "scroll", "wait"])} Use click, type, choose, upload, press, hover, scroll or wait.`);
  });
}
function themes(value: unknown, where: string): Theme[] {
  const items = list(value, where);
  if (!items.length) throw new ConfigError(`${where} is empty.`);
  for (const item of items) if (item !== "light" && item !== "dark") throw new ConfigError(`${where}: "${item}" is not a theme. Use light or dark.`);
  return [...new Set(items)] as Theme[];
}
function devices(value: unknown, where: string): Device[] {
  const items = list(value, where);
  if (!items.length) throw new ConfigError(`${where} is empty.`);
  for (const item of items) if (!Object.hasOwn(DEVICES, item)) throw new ConfigError(`${where}: "${item}" is not a device. Use ${Object.keys(DEVICES).join(", ")}.`);
  return [...new Set(items)] as Device[];
}
function viewport(value: unknown, where: string) {
  const match = typeof value === "string" ? /^(\d+)x(\d+)$/.exec(value) : null;
  if (!match) throw new ConfigError(`${where} must look like 1280x800.`);
  return { width: number(Number(match[1]), `${where} width`, 100, 5000), height: number(Number(match[2]), `${where} height`, 100, 5000) };
}

export function parseConfig(source: string): Config {
  let raw: unknown;
  try { raw = parse(source); } catch (error) { throw new ConfigError(`shots.yml is not valid YAML. ${(error as Error).message}`); }
  if (!isObject(raw)) throw new ConfigError("shots.yml is empty.");
  known(raw, TOP, "shots.yml");

  const url = text(raw.url, "url");
  if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) throw new ConfigError("url must start with http:// or https://.");
  const date = raw.date === undefined ? "2025-01-15T10:00:00Z" : raw.date instanceof Date ? raw.date.toISOString() : text(raw.date, "date");
  if (Number.isNaN(Date.parse(date))) throw new ConfigError(`date "${date}" is not a date.`);
  const storage = raw.localStorage ?? {};
  if (!isObject(storage)) throw new ConfigError("localStorage must be a list of key: value pairs.");
  if (!Array.isArray(raw.shots) || !raw.shots.length) throw new ConfigError("shots.yml needs at least one shot under shots.");

  const defaults = {
    themes: raw.themes === undefined ? ["light" as const] : themes(raw.themes, "themes"),
    devices: raw.devices === undefined ? ["desktop" as const] : devices(raw.devices, "devices"),
    viewport: raw.viewport === undefined ? undefined : viewport(raw.viewport, "viewport"),
    hide: raw.hide === undefined ? [] : list(raw.hide, "hide"),
    redact: raw.redact === undefined ? [] : list(raw.redact, "redact"),
  };
  if (raw.devices !== undefined && raw.viewport !== undefined) throw new ConfigError("Use devices or viewport, not both.");
  const names = new Set<string>(), here = (value: unknown, where: string) => {
    const page = text(value, where);
    if (!page.startsWith("/") || new URL(page, url).origin !== new URL(url).origin) throw new ConfigError(`${where} must be a path such as /pricing.`);
    return page;
  };
  let login: Config["login"];
  if (raw.login !== undefined) {
    if (!isObject(raw.login)) throw new ConfigError("login needs a page and steps.");
    known(raw.login, ["page", "steps"], "login");
    login = { page: here(raw.login.page ?? "/", "login: page"), steps: steps(raw.login.steps, "login: step") };
    for (const [i, { kind }] of login.steps.entries()) if (kind === "upload" || kind === "hover" || kind === "scroll") throw new ConfigError(`login: step ${i + 1}: ${kind} is not needed to sign in. Use click, type, choose, press or wait.`);
  }
  if (raw.strict !== undefined && typeof raw.strict !== "boolean") throw new ConfigError("strict must be true or false.");
  const demo: Config["demo"] = { credit: true };
  if (raw.demo !== undefined) {
    if (!isObject(raw.demo)) throw new ConfigError("demo needs settings, such as link: https://github.com/you/your-app.");
    known(raw.demo, ["link", "text", "credit"], "demo");
    if (raw.demo.link !== undefined) {
      const link = text(raw.demo.link, "demo: link");
      if (!URL.canParse(link) || !/^https?:$/.test(new URL(link).protocol)) throw new ConfigError("demo: link must start with http:// or https://.");
      demo.link = link; demo.text = /^(www\.)?(github|gitlab)\.com$/.test(new URL(link).hostname) ? "Source code" : "Website";
    }
    if (raw.demo.text !== undefined) {
      if (!demo.link) throw new ConfigError("demo: text needs a link to go with it.");
      demo.text = text(raw.demo.text, "demo: text");
      if (demo.text.length > 30) throw new ConfigError("demo: text must be 30 characters or less.");
    }
    if (raw.demo.credit !== undefined && typeof raw.demo.credit !== "boolean") throw new ConfigError("demo: credit must be true or false.");
    demo.credit = raw.demo.credit !== false;
  }
  const shots = raw.shots.map((item, i): Shot => {
    if (!isObject(item)) throw new ConfigError(`Shot ${i + 1} must have a name and a page.`);
    const name = text(item.name, `Shot ${i + 1}: name`);
    const where = `Shot "${name}"`;
    known(item, SHOT, where);
    // The name becomes a file name, so it can never point outside the output folder.
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(name)) throw new ConfigError(`${where}: use only letters, numbers, - and _ in the name.`);
    if (names.has(name.toLowerCase())) throw new ConfigError(`${where} appears twice.`);
    names.add(name.toLowerCase());
    const page = here(item.page ?? "/", `${where}: page`);
    if (item.fullPage !== undefined && typeof item.fullPage !== "boolean") throw new ConfigError(`${where}: fullPage must be true or false.`);
    if (item.login !== undefined && typeof item.login !== "boolean") throw new ConfigError(`${where}: login must be true or false.`);
    if (item.login && !login) throw new ConfigError(`${where}: login needs steps for signing in, under login at the top of shots.yml.`);
    if (item.fullPage && item.selector !== undefined) throw new ConfigError(`${where}: use fullPage or selector, not both.`);
    if (item.devices !== undefined && item.viewport !== undefined) throw new ConfigError(`${where}: use devices or viewport, not both.`);
    const film = item.steps === undefined ? undefined : steps(item.steps, `${where}: step`);
    for (const key of film ? ["selector", "fullPage"] : ["format", "zoom", "width", "strict"]) if (item[key] !== undefined) throw new ConfigError(`${where}: ${key} ${film ? "cannot be used with" : "needs"} steps.`);
    if (item.format !== undefined && item.format !== "gif" && item.format !== "webp") throw new ConfigError(`${where}: format must be gif or webp.`);
    if (item.strict !== undefined && typeof item.strict !== "boolean") throw new ConfigError(`${where}: strict must be true or false.`);
    if (item.zoom !== undefined && typeof item.zoom !== "boolean") throw new ConfigError(`${where}: zoom must be true or false.`);
    const answers = item.answers !== undefined ? text(item.answers, `${where}: answers`) : raw.answers === undefined ? undefined : text(raw.answers, "answers");
    return {
      name, page, answers,
      // Saved answers usually make signing in unnecessary.
      login: typeof item.login === "boolean" ? item.login : login !== undefined && answers === undefined,
      steps: film, format: item.format === "webp" ? "webp" : "gif", zoom: item.zoom === true, strict: (item.strict ?? raw.strict) === true,
      width: item.width === undefined ? undefined : Math.round(number(item.width, `${where}: width`, 100, 2000)),
      alt: item.alt === undefined ? `${film ? "Demo" : "Screenshot"} of ${name.replace(/[-_]+/g, " ")}` : text(item.alt, `${where}: alt`),
      themes: item.themes === undefined ? defaults.themes : themes(item.themes, `${where}: themes`),
      // A shot's own setting wins, whichever of the two it uses.
      devices: item.viewport !== undefined ? ["desktop"] : item.devices === undefined ? defaults.devices : devices(item.devices, `${where}: devices`),
      viewport: item.viewport !== undefined ? viewport(item.viewport, `${where}: viewport`) : item.devices === undefined ? defaults.viewport : undefined,
      selector: item.selector === undefined ? undefined : text(item.selector, `${where}: selector`),
      fullPage: item.fullPage === true,
      hide: [...defaults.hide, ...(item.hide === undefined ? [] : list(item.hide, `${where}: hide`))],
      redact: [...defaults.redact, ...(item.redact === undefined ? [] : list(item.redact, `${where}: redact`))],
    };
  });
  // "home" in dark is saved as home-dark, so another shot may not already have that name.
  const files = shots.flatMap(fileNames);
  const clash = files.find((file, i) => files.findIndex(other => other.toLowerCase() === file.toLowerCase()) !== i);
  if (clash) throw new ConfigError(`Two shots would both be saved as ${clash}. Rename one.`);

  return {
    start: raw.start === undefined ? undefined : text(raw.start, "start"),
    url, date, shots, login, demo,
    readme: raw.readme === undefined ? "README.md" : raw.readme === false ? null : text(raw.readme, "readme"),
    out: raw.out === undefined ? "docs/shots" : text(raw.out, "out"),
    scale: raw.scale === undefined ? 2 : number(raw.scale, "scale", 1, 4),
    localStorage: Object.fromEntries(Object.entries(storage).map(([key, value]) => [key, String(value)])),
    tolerance: raw.tolerance === undefined ? 0.0002 : number(raw.tolerance, "tolerance", 0, 1),
    ...(raw.atOnce === undefined ? {} : { atOnce: Math.round(number(raw.atOnce, "atOnce", 1, 16)) }),
  };
}

export type Variant = { theme: Theme; device: Device; size: Size; file: string };
// One shot can give several pictures. Only what varies is added to the name: home-phone-dark.png
export const variants = (shot: Shot): Variant[] => shot.devices.flatMap(device => shot.themes.map(theme => ({
  theme, device, size: shot.viewport ?? DEVICES[device],
  file: `${[shot.name, shot.devices.length > 1 && device, shot.themes.length > 1 && theme].filter(Boolean).join("-")}.${shot.steps ? shot.format : "png"}`,
})));
export const fileNames = (shot: Shot) => variants(shot).map(variant => variant.file);

export async function loadConfig(path: string): Promise<Config> {
  let source: string;
  try { source = await readFile(path, "utf8"); } catch { throw new ConfigError(`Could not find ${path}. To set up a project, go to its folder and run: torinao init`); }
  return parseConfig(source);
}
