import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { launch } from "./browser.js";
import { ConfigError, parseConfig, variants, type Theme } from "./config.js";
import { openStage } from "./stage.js";
import { startApp } from "./server.js";

export const ACTION = "Ninjax26/torinao", VERSION = "v0";
type Manager = "npm" | "pnpm" | "yarn" | "bun";
export type Project = { name: string; manager: Manager; start?: string; port?: number; hide: string[] };

export const git = (root: string, ...args: string[]) => new Promise<string>(resolve => execFile("git", args, { cwd: root }, (error, out) => resolve(error ? "" : out.trim())));

// What can be read from the project without running anything.
export async function look(root: string): Promise<Project> {
  const has = (file: string) => existsSync(join(root, file));
  const manager: Manager = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : has("bun.lock") || has("bun.lockb") ? "bun" : "npm";
  const base = { name: basename(root), manager, hide: [] };
  const plain: Project = has("index.html") ? { ...base, start: "npx --yes serve -l tcp://127.0.0.1:3000 .", port: 3000 } : base;
  if (!has("package.json")) return plain;
  let pack: { name?: string; scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  try { pack = JSON.parse(await readFile(join(root, "package.json"), "utf8")); } catch { throw new ConfigError("package.json is not valid JSON."); }
  const script = ["dev", "develop", "serve", "start", "preview"].find(name => pack.scripts?.[name]);
  const uses = { ...pack.dependencies, ...pack.devDependencies };
  // Installing the CLI itself can create package.json in a static site.
  if (!script && plain.start && uses.torinao && Object.keys(uses).every(key => key === "torinao" || key === "serve")) {
    return { ...plain, name: pack.name ?? base.name };
  }
  // These draw their own buttons over the page while developing.
  return { ...base, name: pack.name ?? base.name, start: script && `${manager === "yarn" ? "yarn" : `${manager} run`} ${script}`, hide: [...(uses.next ? ["nextjs-portal"] : []), ...(uses.astro ? ["astro-dev-toolbar"] : [])] };
}

type Seen = { themes: Theme[]; pages: string[] };
// Opens the running app once in light and once in dark, and reads the links on it.
export async function visit(url: string, hide: string[]): Promise<Seen> {
  const config = parseConfig(JSON.stringify({ url, scale: 1, themes: ["light", "dark"], hide, shots: [{ name: "home" }] }));
  const browser = await launch();
  try {
    const looks: Buffer[] = []; let pages: string[] = [];
    for (const variant of variants(config.shots[0])) {
      const stage = await openStage(browser, config, config.shots[0], variant);
      try {
        looks.push((await stage.take()).png);
        pages = await stage.page.evaluate(() => [...document.querySelectorAll<HTMLAnchorElement>("a[href]")].filter(link => link.origin === location.origin && link.pathname !== location.pathname && !/\.\w+$/.test(link.pathname) && !link.download).map(link => link.pathname));
      } finally { await stage.close(); }
    }
    return { themes: looks[0].equals(looks[1]) ? ["light"] : ["light", "dark"], pages: [...new Set(pages)].slice(0, 5) };
  } finally { await browser.close(); }
}

export const quote = (value: string) => /^[\w./:-][\w ./:-]*$/.test(value) && !/: |:$|^\W*$|^[-\d.]+$/.test(value) ? value : JSON.stringify(value);
export const nameFor = (page: string) => page.replace(/%[0-9a-f]{2}/gi, "-").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "page";

export function shotsFile({ name, start, hide }: Project, url: string, { themes, pages }: Seen, readme = "README.md"): string {
  const names = new Set(["home"]), more = pages.flatMap(page => {
    const name = nameFor(page); if (names.has(name)) return []; names.add(name);
    return [`  # - name: ${name}`, `  #   page: ${quote(page)}`];
  });
  return [
    "# Pictures torinao keeps up to date. All settings: https://github.com/Ninjax26/torinao#settings",
    ...(start ? [`start: ${quote(start)}`] : []), `url: ${url}`, ...(readme !== "README.md" ? [`readme: ${quote(readme)}`] : []),
    ...(themes.length > 1 ? ["themes: [light, dark]"] : []), ...(hide.length ? [`hide: [${hide.join(", ")}]`] : []),
    "", "shots:", "  - name: home", `    alt: ${quote(`The ${name} home page`)}`,
    ...(more.length ? ["", "  # Pages found on your site. Remove the # to add one.", ...more] : []),
    "", "  # A short film of someone using your app:",
    "  # - name: demo", "  #   format: webp", "  #   steps:", "  #     - click: Get started", "  #     - wait: Welcome", "",
  ].join("\n");
}

// The project's own name for itself is usually nicer than the one in package.json.
export function titleOf(readme: string | null): string | null {
  const line = readme?.replace(/^(```|~~~)[\s\S]*?^\1/gm, "").match(/^# +(.+)$/m)?.[1] ?? "";
  const plain = line.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]*>|[*_`#]|\p{Extended_Pictographic}|\uFE0F/gu, "").trim().split(/ [-–—|:] |: /)[0].trim();
  return plain && plain.length <= 40 ? plain : null;
}

// Puts the marker below the title and its first paragraph.
export function markReadme(source: string | null, name: string, marker = "<!-- torinao:home -->\n<!-- /torinao -->"): string {
  if (source === null) return `# ${name}\n\n${marker}\n`;
  const line = source.includes("\r\n") ? "\r\n" : "\n", lines = source.split(/\r?\n/);
  // A title can also be a line with ==== under it.
  const title = (i: number) => /^# \S/.test(lines[i]) || (i > 0 && /^=+\s*$/.test(lines[i]) && lines[i - 1].trim() !== "");
  let at = 0, code = false;
  while (at < lines.length && (code || !title(at))) { if (/^(```|~~~)/.test(lines[at])) code = !code; at++; }
  if (at === lines.length) at = -1;
  else {
    let next = at + 1; while (next < lines.length && !lines[next].trim()) next++;
    // Only a real paragraph is kept above the picture, not the next heading, list or example.
    if (next < lines.length && !/^(#|```|~~~|[-*+] |\d+\. |>|\|)/.test(lines[next])) { at = next; while (at + 1 < lines.length && lines[at + 1].trim()) at++; }
  }
  const before = lines.slice(0, at + 1), after = lines.slice(at + 1); while (after.length && !after[0].trim()) after.shift();
  return [...before, ...(before.length ? [""] : []), ...marker.split("\n"), ...(after.length ? ["", ...after] : [""])].join(line);
}

type Setup = { lock: boolean; node: boolean; berry: boolean; pack: boolean };
// The steps before anything of the project can run on GitHub.
export function prepare(manager: Manager, { lock, node, berry, pack }: Setup): string {
  const install = { npm: lock ? "npm ci" : "npm install", pnpm: "pnpm install --frozen-lockfile", yarn: berry ? "yarn install --immutable" : "yarn install --frozen-lockfile", bun: "bun install --frozen-lockfile" }[manager];
  const setup = manager === "pnpm" ? "      - uses: pnpm/action-setup@v6\n" + (pack ? "" : "        with: { version: latest }\n") : manager === "bun" ? "      - uses: oven-sh/setup-bun@v2\n" : "";
  return `${setup}      - uses: actions/setup-node@v7
        with: { ${node ? "node-version-file: .nvmrc" : "node-version: 22"} }
${berry ? "      - run: corepack enable\n" : ""}      - run: ${install}`;
}
export const setupOf = async (root: string, manager: Manager): Promise<Setup> => ({
  lock: existsSync(join(root, "package-lock.json")), node: existsSync(join(root, ".nvmrc")), berry: manager === "yarn" && existsSync(join(root, ".yarnrc.yml")),
  pack: /"packageManager"\s*:/.test(await readFile(join(root, "package.json"), "utf8").catch(() => "")),
});
export const mainBranch = async (root: string) => (await git(root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD")).replace(/^origin\//, "") || await git(root, "branch", "--show-current") || "main";
export async function readmeOf(root: string): Promise<string> {
  // Use the spelling on disk even on a case-insensitive Mac/Windows: GitHub CI is case-sensitive.
  const names = ["README.md", "readme.md", "Readme.md"], entries = await readdir(root);
  return names.find(name => entries.includes(name)) ?? entries.find(name => name.toLowerCase() === "readme.md") ?? names[0];
}

export function workflowFile(manager: Manager, branch: string, setup: Setup): string {
  return `# Retakes the pictures in shots.yml. Made by torinao init.
name: Torinao
on:
  push:
    branches: [${quote(branch)}]
  pull_request:
concurrency:
  group: torinao-\${{ github.ref }}
  cancel-in-progress: true
permissions: {}

jobs:
  # Runs your app, so it can only read.
  capture:
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    permissions: { contents: read }
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
${prepare(manager, setup)}
      - uses: ${ACTION}@${VERSION}

  # Can write, so it never runs your app. It also runs when a picture could not be taken, to say so.
  publish:
    needs: capture
    if: \${{ !cancelled() && github.actor != 'dependabot[bot]' && (github.event_name == 'push' || github.event.pull_request.head.repo.full_name == github.repository) }}
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    permissions: { contents: write, pull-requests: write }
    steps:
      - uses: actions/setup-node@v7
        with: { node-version: 22 }
      - uses: ${ACTION}/publish@${VERSION}
`;
}

// ready runs once it is clear that there is something to do, for example to download the browser.
export async function init(root: string, options: { start?: string; url?: string; action: boolean }, say: (text: string) => void, ready = async () => {}): Promise<void> {
  if (existsSync(join(root, "shots.yml"))) throw new ConfigError("This project already has a shots.yml. Run torinao to take the pictures.");
  const project = await look(root);
  if (options.start) project.start = options.start;
  if (options.url && !/^https?:\/\/[^\s/]+/.test(options.url)) throw new ConfigError("--url must start with http:// or https://.");
  if (!project.start && !options.url) throw new ConfigError(`Could not tell how to start this project. Tell torinao, for example:\n\n  torinao init --start "npm run dev"\n\nIf it is already running:\n\n  torinao init --url http://localhost:3000`);

  await ready();
  say(project.start ? `Starting your app with: ${project.start}` : `Looking at ${options.url}`);
  const app = await startApp(project.start, options.url ? new URL(options.url).origin : null, root);
  let seen: Seen;
  try {
    say(`Found it at ${app.url}`);
    seen = await visit(app.url, project.hide);
  } finally { await app.stop(); }
  say(seen.themes.length > 1 ? "It has a light and a dark look, so both are taken." : "Light and dark look the same, so one picture is enough.");

  const path = join(root, await readmeOf(root));
  const readme = await readFile(path, "utf8").catch(() => null);
  project.name = titleOf(readme) ?? project.name;
  await writeFile(join(root, "shots.yml"), shotsFile(project, app.url, seen, basename(path)), { flag: "wx" });
  say("Made shots.yml");

  if (!readme?.includes("<!-- torinao:")) { await writeFile(path, markReadme(readme, project.name)); say(`${readme === null ? "Made" : "Added a place for the picture to"} ${basename(path)}`); }

  if (!options.action) return;
  const top = await git(root, "rev-parse", "--show-toplevel"), file = join(root, ".github/workflows/torinao.yml");
  if (!top) return say("This folder is not a git repository, so the GitHub Action was left out.");
  if (await realpath(top) !== await realpath(root)) return say("This is a folder inside a bigger repository, so the GitHub Action was left out. See the README to add it by hand.");
  if (existsSync(file)) return;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, workflowFile(project.manager, await mainBranch(root), await setupOf(root, project.manager)));
  say("Made .github/workflows/torinao.yml");
  if ([".env", ".env.local"].some(name => existsSync(join(root, name)))) say("Your app has a .env file, which GitHub does not see. If the app needs it, add those values to the capture job.");
}
