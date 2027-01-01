import { createReadStream, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { cp, lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { cleanAgain } from "./again.js";
import { loadAnswers } from "./answers.js";
import { Cleaner } from "./clean.js";
import { ConfigError, type Config, type Shot } from "./config.js";
import { didYouMean } from "./near.js";
import { demoPage, type Database, type DemoData } from "./demo-page.js";
import { fakeSockets, matcher } from "./sockets.js";

const SCRIPT = "torinao-demo.js", FILES = "torinao-demo", MARK = "Made by torinao demo.", MANIFEST = "torinao-demo-manifest.json";
const ENDS: Record<string, string> = { "application/pdf": ".pdf", "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "image/svg+xml": ".svg", "audio/mpeg": ".mp3", "video/mp4": ".mp4" };
export const BASES = "Tell your build tool: base in Vite and Astro, basePath in Next.js, paths.base in SvelteKit, --base-href in Angular.";
const size = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

async function list(folder: string): Promise<string[]> {
  return (await readdir(folder, { recursive: true, withFileTypes: true })).filter(item => item.isFile()).map(item => relative(folder, join(item.parentPath, item.name)).split(sep).join("/"));
}
// Where the app expects to live, such as / or /my-project/. Read from how its pages ask for their own files.
export const baseOf = (html: string, files: string[]): string => toldBase(html, files) ?? "/";
// null when the page does not say, because it asks for no files.
function toldBase(html: string, files: string[]): string | null {
  // Angular says it once for the whole page.
  const told = /<base\b[^>]*?\bhref=["'](\/[^"']*)["']/i.exec(html)?.[1]; if (told) return told.replace(/[^/]*$/, "");
  for (const [, address] of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/g)) {
    if (/^(https?:)?\/\//.test(address)) continue;
    const path = address.split(/[?#]/)[0], file = files.filter(name => path === name || path.endsWith("/" + name)).sort((a, b) => b.length - a.length)[0];
    if (file && /\.(m?js|css)$/.test(file)) return path.slice(0, path.length - file.length) || "./";
  }
  return null;
}

// Where build tools usually put the finished app.
export async function findBuild(root: string): Promise<string | null> {
  const inDist = (await readdir(join(root, "dist"), { withFileTypes: true }).catch(() => [])).filter(item => item.isDirectory()).flatMap(({ name }) => [`dist/${name}/browser`, `dist/${name}`]);
  return ["dist", "build", "out", ".output/public", ...inDist].find(folder => existsSync(join(root, folder, "index.html"))) ?? null;
}

// Record what Torinao made, including empty folders and file contents. Refuse to overwrite
// local additions or modifications on a subsequent run; an old ownership marker alone is not enough.
async function inventory(folder: string): Promise<string> {
  const entries: [string, string | null][] = [];
  for (const item of await readdir(folder, { recursive: true, withFileTypes: true })) {
    const path = join(item.parentPath, item.name), name = relative(folder, path).split(sep).join("/");
    // Looking at a folder in Finder or Explorer leaves these behind.
    if (name === MANIFEST && item.isFile() || /^(\.DS_Store|Thumbs\.db|desktop\.ini)$/.test(item.name)) continue;
    if (item.isDirectory()) entries.push([name, null]);
    else if (item.isFile()) {
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(path)) hash.update(chunk);
      entries.push([name, hash.digest("hex")]);
    } else throw new ConfigError(`${name} is not a regular file or folder. Use a normal folder for the demo.`);
  }
  return JSON.stringify(entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) + "\n";
}

const info = (path: string) => lstat(path).catch(error => { if (error.code === "ENOENT") return null; throw error; });
async function replaceable(folder: string, out: string) {
  const existing = await info(folder);
  if (!existing) return false;
  if (!existing.isDirectory()) throw new ConfigError(`${out} is a file or link. Give the demo a folder of its own with --out.`);
  if (!(await readdir(folder)).length) return true;
  const script = join(folder, SCRIPT), manifest = join(folder, MANIFEST);
  if (!(await info(script))?.isFile() || !(await readFile(script, "utf8")).startsWith(`// ${MARK}`)) throw new ConfigError(`${out} already has other files in it. Pick another folder with --out.`);
  if (!(await info(manifest))?.isFile()) throw new ConfigError(`${out} was made by an older version of torinao, so it is not known whether you changed anything in it. Delete it if you did not, or pick another folder with --out.`);
  if (await readFile(manifest, "utf8") !== await inventory(folder)) throw new ConfigError(`${out} was changed or added to since it was made. Delete it if you do not need that, or pick another folder with --out.`);
  return true;
}

// Makes a copy of the built app that answers itself from a recording, so it needs no server.
export async function makeDemo(root: string, config: Config, name: string, { build, out, at, say, check }: { build?: string; out: string; at?: string; say: (text: string) => void; check?: (folder: string, base: string, shot: Shot) => Promise<void> }): Promise<{ folder: string; base: string }> {
  const shot = config.shots.find(shot => shot.name === name);
  if (!shot) throw new ConfigError(`shots.yml has no shot called "${name}".${didYouMean(name, config.shots.map(({ name }) => name))} Record it first: torinao record ${name}`);
  if (!shot.answers) throw new ConfigError(`"${name}" has no saved answers or browser state. A film alone cannot make a demo. For an app that loads data, run torinao record with a new name and trigger the request while recording. For a fully static app, serve its built files directly.`);
  const place = build ?? await findBuild(root);
  if (!place || !existsSync(join(resolve(root, place), "index.html"))) throw new ConfigError(`${place ? `There is no index.html in ${place}` : "Could not find your built app"}. Build it first (often: npm run build). If it ends up in an unusual folder, name it: torinao demo ${name} --build <folder>\nApps whose own server makes the pages, such as many Next.js apps, do not work yet.`);
  const from = resolve(root, place), folder = resolve(root, out);
  const within = (a: string, b: string) => { const path = relative(a, b); return !path.startsWith("..") && path !== resolve(path); };
  if (within(folder, from) || within(from, folder) || within(folder, root)) throw new ConfigError(`${out} is not a good place for the demo. Give it a folder of its own with --out.`);
  await replaceable(folder, out);

  const saved = await loadAnswers(resolve(root, shot.answers));
  // Build in a sibling temporary folder. A failed build cannot spoil the previous working demo.
  await mkdir(dirname(folder), { recursive: true });
  const stage = await mkdtemp(join(dirname(folder), ".torinao-stage-")), next = join(stage, "next"), previous = join(stage, "previous");
  let keepStage = false;
  try {
    await cp(from, next, { recursive: true, filter: async file => {
      if (/^\.(env|git|npmrc)/.test(basename(file))) return false;
      if ((await lstat(file)).isSymbolicLink()) throw new ConfigError(`The build contains a symbolic link. Use a build with ordinary files instead: ${relative(from, file)}.`);
      return true;
    } });
    if (await info(join(next, MANIFEST))) throw new ConfigError(`The build contains ${MANIFEST}, which is reserved for Torinao's file inventory.`);
    const lines: string[] = [];
    const base = await buildDemo(next, config, shot, saved, root, place, folder, text => lines.push(text), at);
    // A demo that does not work never takes the place of one that does.
    await check?.(next, base, shot);
    await writeFile(join(next, MANIFEST), await inventory(next), { flag: "wx" });

    // Move the old folder only after the new one is ready. Check it again in case the user
    // added something while the build was running. If promotion fails, move it back.
    if (await replaceable(folder, out)) {
      await rename(folder, previous);
      keepStage = true;
    }
    try {
      if (keepStage) await replaceable(previous, out);
      await rename(next, folder);
    } catch (error) {
      if (keepStage) {
        try { await rename(previous, folder); keepStage = false; }
        catch { throw new ConfigError(`Could not restore ${out}. The previous demo is safe in ${previous}. Move it back before retrying.`); }
      }
      throw error;
    }
    keepStage = false;
    for (const line of lines) say(line);
    return { folder, base };
  } finally {
    if (!keepStage) await rm(stage, { recursive: true, force: true }).catch(() => {});
  }
}

async function buildDemo(folder: string, config: Config, shot: Config["shots"][number], saved: Awaited<ReturnType<typeof loadAnswers>>, root: string, place: string, destination: string, say: (text: string) => void, at?: string): Promise<string> {
  const built = await list(folder), pages = built.filter(file => file.endsWith(".html")), own = toldBase(await readFile(join(folder, "index.html"), "utf8"), built) ?? at ?? "/";
  if (at && own.startsWith("/") && own !== at) throw new ConfigError(`The demo will be at ${at}, but your build expects to live at ${own}, so the page would stay empty. ${BASES}`);
  // A build that works in any folder is tried in the one where it will be.
  const base = at && !own.startsWith("/") ? at : own;

  const files: { file: string; bytes: number; from: string }[] = [], seen = new Map<string, string>();
  const answers: DemoData["answers"] = [];
  for (const { ...answer } of saved.answers) {
    // Pictures made of text (SVG) are files too, because the page may ask for them itself.
    if (!answer.binary && !/^image\//.test(answer.type)) { answers.push(answer); continue; }
    let file = seen.get(answer.body);
    if (!file) {
      file = `${FILES}/${files.length + 1}${ENDS[answer.type.split(";")[0]] ?? ".bin"}`; seen.set(answer.body, file);
      const bytes = Buffer.from(answer.body, answer.binary ? "base64" : "utf8"); await mkdir(join(folder, FILES), { recursive: true }); await writeFile(join(folder, file), bytes);
      files.push({ file, bytes: bytes.length, from: new URL(answer.url).pathname });
    }
    answers.push({ ...answer, body: "", file });
  }
  // shots.yml may be private, but the demo is not.
  const cleaner = new Cleaner(), settings = Object.entries(config.localStorage).map(([key, value]): [string, string] => [key, cleaner.sweep(String(cleaner.value(value, key)))]), left = settings.filter(([key, value]) => value !== config.localStorage[key]).map(([key]) => key);
  const { about: _, databases, ...rest } = saved, data: DemoData = { ...rest, databases: databases as Database[] | undefined, answers, settings, page: shot.page, built, typed: [...new Set((shot.steps ?? []).flatMap(step => step.kind === "type" && step.text.trim().length > 2 ? [step.text.trim()] : []))], credit: config.demo.credit, ...(config.demo.link ? { link: { href: config.demo.link, text: config.demo.text! } } : {}) };
  await writeFile(join(folder, SCRIPT), `// ${MARK} It answers the app from a recording, so nothing is sent anywhere.\n(${demoPage})(JSON.parse(${JSON.stringify(JSON.stringify(data))}), ${matcher}, ${fakeSockets});\n`);

  // Even if something above missed a request or a form, the browser would not let it out.
  for (const page of pages) {
    const up = own.startsWith("/") ? own : "../".repeat(page.split("/").length - 1) || "./";
    const head = `<meta http-equiv="Content-Security-Policy" content="connect-src 'self' data: blob:; form-action 'self'"><script charset="utf-8" src="${up}${SCRIPT}"></script>`;
    const html = await readFile(join(folder, page), "utf8"), next = /<head(\s[^>]*)?>/i.test(html) ? html.replace(/<head(\s[^>]*)?>/i, all => all + head) : html.replace(/^(\s*<!doctype[^>]*>)?(\s*<html\b[^>]*>)?/i, all => all + head);
    await writeFile(join(folder, page), next);
  }
  // Static hosts show this for addresses that are not files, and the app then finds its own way.
  if (!existsSync(join(folder, "404.html"))) await cp(join(folder, "index.html"), join(folder, "404.html"));

  say(`Made ${relative(root, destination) || destination}: your app from ${place} with ${answers.length} recorded ${answers.length === 1 ? "answer" : "answers"}. It needs no server.`);
  say(`\n  Everything in it will be public. This is what the recording adds to your app:`);
  const rows = new Map<string, { times: number; bytes: number }>(), many = new Set(answers.map(({ url }) => new URL(url).host)).size > 1;
  for (const { method, url, body, file } of answers) { const { host, pathname } = new URL(url), key = `${method} ${many ? host : ""}${pathname}`, row = rows.get(key) ?? { times: 0, bytes: 0 }; row.times++; row.bytes += file ? 0 : Buffer.byteLength(body); rows.set(key, row); }
  for (const [key, { times, bytes }] of rows) say(`    ${key}${times > 1 ? `  ×${times}` : ""}${bytes ? `  ${size(bytes)}` : ""}`);
  for (const { url, messages } of saved.sockets ?? []) say(`    LIVE ${many ? new URL(url).host : ""}${new URL(url).pathname}  ×${messages.length}`);
  const stored = [...saved.local, ...saved.session, ...saved.cookies].map(({ name }) => name).concat(Object.keys(config.localStorage), (saved.databases as Database[] | undefined ?? []).map(({ name }) => `database ${name}`));
  if (left.length) say(`    ${left.join(", ")} under localStorage in shots.yml looked like a secret or an email address, so it was replaced.`);
  const { places } = cleanAgain(saved);
  if (places.length) say(`    WARNING: this version of torinao would take more out of the recording, in ${places.slice(0, 3).join(", ")}${places.length > 3 ? ` and ${places.length - 3} more places` : ""}. Unless you put it there yourself, run torinao clean ${shot.name} and make the demo again.`);
  if (stored.length) say(`    KEPT IN THE BROWSER ${[...new Set(stored)].join(", ")}`);
  for (const { file, bytes, from } of files.slice(0, 12)) say(`    FILE anyone can download: ${file}  ${size(bytes)}  (from ${from})`);
  if (files.length > 12) say(`    and ${files.length - 12} more files in ${FILES}`);
  say("  Names, messages and documents are what you saw while recording. If any of it is private, record again with sample data.");
  if (!at && own !== "/" && own !== "./") say(`\n  Your build expects to live at ${own}, so put it there.`);
  return base;
}

export const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".pdf": "application/pdf", ".woff2": "font/woff2", ".woff": "font/woff", ".wasm": "application/wasm" };
// Shows the folder the way a static host such as GitHub Pages would.
export async function serveDemo(folder: string, base: string, port = 0): Promise<{ url: string; close: () => void }> {
  const start = base.startsWith("/") ? base : "/";
  const server = createServer(async (request, response) => {
    const send = (code: number, file: string) => readFile(file).then(data => { response.writeHead(code, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }); response.end(data); }, () => { response.writeHead(404); response.end(); });
    let path = ""; try { path = decodeURIComponent(new URL(request.url!, "http://x").pathname); } catch { response.writeHead(400); return response.end(); }
    if (!path.startsWith(start)) { response.writeHead(302, { location: start }); return response.end(); }
    if (request.method !== "GET" && request.method !== "HEAD") { response.writeHead(405); return response.end(); }
    let file = resolve(folder, path.slice(start.length));
    const way = relative(folder, file);
    // On Windows a path may also lead to another drive.
    if (way.startsWith("..") || isAbsolute(way)) { response.writeHead(404); return response.end(); }
    // Static hosts show about.html or about/index.html at /about. Next.js makes a folder of the same name next to the file.
    const folderHere = (await stat(file).catch(() => null))?.isDirectory();
    if (folderHere || !existsSync(file)) file = [`${file}.html`, join(file, "index.html")].find(name => name !== `${folder}.html` && existsSync(name)) ?? join(folder, "missing");
    return existsSync(file) ? send(200, file) : send(404, join(folder, "404.html"));
  });
  await new Promise<void>((done, fail) => { server.once("error", fail); server.listen(port, "127.0.0.1", done); });
  return { url: `http://localhost:${(server.address() as { port: number }).port}${start}`, close: () => { server.closeAllConnections(); server.close(); } };
}
