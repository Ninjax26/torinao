import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, posix, relative, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { build, type Plugin } from "esbuild";
import { boxed, shell, type BothData, type Side } from "./both-page.js";
import { ConfigError, variants, type Config } from "./config.js";
import { makeDemo, TYPES } from "./demo.js";

// GitHub takes no more than this for a page on a pull request.
export const MOST = 16 * 1024 * 1024;
const mega = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;
const attribute = (tag: string, name: string) => { const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag); return found ? found[1] ?? found[2] ?? found[3] : undefined; };
const plain = (text: string) => text.replaceAll("&amp;", "&");

// Each text is kept once, however many files of both versions have it.
class Texts { readonly all: string[] = []; private at = new Map<string, number>(); add(text: string) { let index = this.at.get(text); if (index === undefined) { index = this.all.push(text) - 1; this.at.set(text, index); } return index; } }

// Reads a finished demo and writes down everything in it, so that it can run without asking for a single file.
async function pack(folder: string, base: string, label: string, texts: Texts, say: (text: string) => void): Promise<Side> {
  const origin = "http://app.torinao.test", start = base.startsWith("/") ? base : "/";
  const names = (await readdir(folder, { recursive: true, withFileTypes: true })).filter(item => item.isFile()).map(item => relative(folder, join(item.parentPath, item.name)).split(sep).join("/")).filter(name => !/\.map$|^torinao-demo-manifest\.json$/.test(name));
  const files: Side["files"] = {}, pages: Side["pages"] = {}, scripts: Side["scripts"] = [], used = new Set<string>(), outside = new Set<string>(); let media = 0;
  // Where an address in one of the files leads, seen from the file it is in.
  const find = (address: string, from: string): string | undefined => {
    let to: URL; try { to = new URL(plain(address), new URL(from, origin + start)); } catch { return undefined; }
    if (to.origin !== origin) { if (/^https?:$/.test(to.protocol)) outside.add(to.host); return undefined; }
    let path = to.pathname; try { path = decodeURIComponent(path); } catch { /* as it is */ }
    return path.startsWith(start) && names.includes(path.slice(start.length)) ? path.slice(start.length) : undefined;
  };
  const code = (text: string, name: string) => text.replace(/\bimport\.meta\.url\b/g, JSON.stringify(new URL(name, origin + start).href)).replace(/\b(?:document|window)\.location\b/g, "location").replace(/\/\/# sourceMappingURL=.*$/gm, "");
  const style = async (text: string, name: string): Promise<string> => {
    let out = "", last = 0;
    for (const found of text.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)|@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?([^;]*);/g)) {
      const address = found[1] ?? found[2] ?? found[3] ?? found[4], file = /^(data:|#)/.test(address) ? undefined : find(address, name);
      out += text.slice(last, found.index); last = found.index + found[0].length;
      if (!file) out += found[4] && !/^data:/.test(address) ? "" : found[0];
      else if (found[4]) out += found[5].trim() ? `@media ${found[5].trim()}{${await style(await readFile(join(folder, file), "utf8"), file)}}` : await style(await readFile(join(folder, file), "utf8"), file);
      else out += `url("data:${TYPES[extname(file)]?.split(";")[0] ?? "application/octet-stream"};base64,${(await readFile(join(folder, file))).toString("base64")}")`;
    }
    return out + text.slice(last);
  };
  // One script instead of many that ask for each other, because this page cannot load any.
  const bundle = async (sources: string[], name: string): Promise<string> => {
    const plugin: Plugin = { name: "torinao", setup(make) {
      make.onResolve({ filter: /.*/ }, ({ path, importer, namespace, kind }) => {
        if (kind === "entry-point") return { path, namespace: "page" };
        if (namespace === "page" && /^torinao:\d+$/.test(path)) return { path, namespace: "part" };
        if (/^(data|blob):/.test(path)) return { path, external: true };
        const file = find(path, namespace === "part" ? name : importer);
        return file ? { path: file, namespace: "built" } : { path, external: true };
      });
      make.onLoad({ filter: /.*/, namespace: "page" }, () => ({ contents: sources.map((_, i) => `import "torinao:${i}";`).join(""), loader: "js" }));
      make.onLoad({ filter: /.*/, namespace: "part" }, ({ path }) => ({ contents: code(sources[Number(path.slice(8))], name), loader: "js" }));
      make.onLoad({ filter: /.*/, namespace: "built" }, async ({ path }) => { used.add(path); return /\.json$/.test(path) ? { contents: await readFile(join(folder, path), "utf8"), loader: "json" } : { contents: code(await readFile(join(folder, path), "utf8"), path), loader: "js" }; });
    } };
    const { outputFiles } = await build({ entryPoints: ["page"], bundle: true, format: "esm", platform: "browser", target: "esnext", write: false, define: { "import.meta": JSON.stringify({ url: origin + start }) }, minifyWhitespace: true, legalComments: "none", charset: "utf8", logLevel: "silent", plugins: [plugin] }).catch((error: Error) => { throw new ConfigError(`${label}: the scripts of ${name} could not be put together. ${error.message.split("\n").slice(0, 3).join(" ")}`); });
    return outputFiles[0].text;
  };

  for (const page of names.filter(name => name.endsWith(".html"))) {
    const html = (await readFile(join(folder, page), "utf8")).replace(/<!--(?!\[|\$|\/|\?)[^]*?-->/g, "").replace(/^\s*<!doctype[^>]*>/i, "").replace(/<meta\b[^>]*http-equiv=["']?content-security-policy[^>]*>/gi, "").replace(/<base\b[^>]*>/gi, "");
    const base = /<base\b[^>]*?\bhref=["']([^"']+)["']/i.exec(await readFile(join(folder, page), "utf8"))?.[1], from = base ? posix.relative(start, new URL(base, origin + start).pathname) + "/x" : page;
    const modules: string[] = [], late: string[] = []; let out = "", last = 0;
    for (const found of html.matchAll(/<script\b((?:"[^"]*"|'[^']*'|[^"'>])*)>([^]*?)<\/script\s*>|<link\b(?:"[^"]*"|'[^']*'|[^"'>])*>/gi)) {
      out += html.slice(last, found.index); last = found.index + found[0].length;
      const tag = ` ${found[1] ?? found[0].slice(5, -1)}`;
      if (found[2] === undefined) {
        const rel = attribute(tag, "rel") ?? "", href = attribute(tag, "href") ?? "";
        if (/\bstylesheet\b/i.test(rel)) { const file = find(href, from); if (file) out += `<script>__torinao.style(${JSON.stringify(new URL(file, origin + start).href)},${JSON.stringify(attribute(tag, "media") ?? "")})</script>`; }
        else if (!/preload|prefetch|preconnect|icon|manifest/i.test(rel)) out += found[0];
        continue;
      }
      const type = (attribute(tag, "type") ?? "").toLowerCase(), src = attribute(tag, "src");
      if (type && !/^(module|text\/javascript|application\/javascript)$/.test(type)) { if (type !== "importmap") out += found[0]; continue; }
      if (/\snomodule\b/i.test(tag)) continue;
      const file = src === undefined ? undefined : find(src, from);
      if (file === "torinao-demo.js" || src !== undefined && !file) continue;
      if (type === "module") { modules.push(file ? `import ${JSON.stringify(new URL(file, origin + start).pathname)};` : found[2]); continue; }
      const text = file ? await readFile(join(folder, file), "utf8") : found[2], wait = file !== undefined && /\s(defer|async)\b/i.test(tag);
      const index = scripts.push({ text: texts.add(/\bimport\s*\(/.test(text) ? await bundle([text], file ?? from) : code(text, file ?? page)), kind: /\bimport\s*\(/.test(text) ? "joined" : "plain", ...(src === undefined ? {} : { src: plain(src) }) }) - 1;
      // A script that needs to know where it stands has to run there.
      const call = `<script>__torinao.run(${index}${wait ? ",true" : ""})</script>`; if (wait) late.push(call); else out += call;
    }
    out += html.slice(last);
    if (modules.length) late.push(`<script>__torinao.run(${scripts.push({ text: texts.add(await bundle(modules, from)), kind: "module" }) - 1})</script>`);
    const end = `${late.join("")}<script>__torinao.late()</script>`, at = out.toLowerCase().lastIndexOf("</body>");
    pages[page] = texts.add(at < 0 ? out + end : out.slice(0, at) + end + out.slice(at));
  }
  for (const name of names) {
    if (used.has(name) || name === "torinao-demo.js") continue;
    // GitHub's frame plays no video or sound, and they are large.
    if (/\.(mp4|webm|mov|m4v|ogv|mp3|m4a|ogg|wav)$/i.test(name)) { media++; continue; }
    const type = TYPES[extname(name)] ?? "application/octet-stream";
    if (/^(text\/|application\/json|image\/svg)|javascript/.test(type)) { const text = await readFile(join(folder, name), "utf8"); files[name] = [type, texts.add(/css/.test(type) ? await style(text, name) : /javascript/.test(type) ? code(text, name) : text), 0]; }
    else files[name] = [type, texts.add((await readFile(join(folder, name))).toString("base64")), 1];
  }
  if (outside.size) say(`Note: ${label} loads something from ${[...outside].join(", ")}. That page has no network, so it is missing there.`);
  if (media) say(`Note: ${label} has ${media === 1 ? "a video or sound" : `${media} videos or sounds`}, which GitHub does not play on a pull request. Left out.`);
  // The script of the demo starts itself. Here it is told about the page it is in.
  const demo = (await readFile(join(folder, "torinao-demo.js"), "utf8")).trimEnd().replace(/\);$/, ", box);");
  // It is written into a script of the page. What the server sent is in it, and must not be able to end that script.
  const closed = demo.replaceAll("</", "<\\/").replaceAll("<!--", "<\\!--");
  return { label, origin, base: start, start, files, pages, scripts, demo: texts.add(closed) };
}

const STYLE = `body{margin:0}#torinao-both{box-sizing:border-box;height:max(100vh,600px);display:flex;flex-direction:column;gap:10px;padding:10px;background:#f6f8fa;color:#1f2328;font:14px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
#torinao-both *{box-sizing:border-box}#torinao-both .bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;min-height:32px}
#torinao-both .views{display:flex}#torinao-both button{font:inherit;color:inherit;background:#fff;border:1px solid #d1d9e0;border-radius:6px;padding:4px 12px;cursor:pointer}#torinao-both button:hover{background:#eff2f5}
#torinao-both .views button{border-radius:0;margin-left:-1px}#torinao-both .views button:first-child{border-radius:6px 0 0 6px}#torinao-both .views button:last-child{border-radius:0 6px 6px 0}#torinao-both .views [aria-pressed=true]{background:#1f2328;border-color:#1f2328;color:#fff}
#torinao-both :focus-visible{outline:2px solid #0969da;outline-offset:2px}#torinao-both .link{display:flex;gap:6px;align-items:center;cursor:pointer}#torinao-both input{margin:0}
#torinao-both .note{margin:0;flex:1 1 220px;min-width:0;visibility:hidden}#torinao-both .note.on{visibility:visible;color:#9a6700;font-weight:600}#torinao-both .made{margin-left:auto;color:#59636e}
#torinao-both .stage{position:relative;flex:1;min-height:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:10px}#torinao-both .stage.one{grid-template-columns:minmax(0,1fr)}
#torinao-both .pane{display:flex;flex-direction:column;gap:6px;min-width:0;min-height:0}#torinao-both .pane.away{position:absolute;inset:0;visibility:hidden}#torinao-both .head{display:flex;gap:10px;min-width:0;align-items:baseline}#torinao-both [hidden]{display:none}#torinao-both .apart{flex:none;max-width:75%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:1px 8px;border-radius:99px;background:#fff1c2;color:#7a4b00;font-weight:600;font-size:12px}#torinao-both button.due{background:#1f2328;border-color:#1f2328;color:#fff}#torinao-both .where{color:#59636e;font:12px ui-monospace,Menlo,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#torinao-both .room{flex:1;min-height:0;position:relative;overflow:hidden;border:1px solid #d1d9e0;border-radius:8px;background:#fff}#torinao-both iframe{position:absolute;top:0;left:0;border:0;transform-origin:0 0}
#torinao-both noscript,#torinao-both .wait{margin:auto;color:#59636e}
@media(max-width:700px){#torinao-both .stage{grid-auto-flow:row;grid-template-columns:minmax(0,1fr);grid-auto-rows:minmax(0,1fr)}#torinao-both .note{display:none}#torinao-both .note.on{display:block;order:9;flex-basis:100%}}
@media(prefers-color-scheme:dark){#torinao-both{background:#0d1117;color:#f0f6fc}#torinao-both button{background:#212830;border-color:#3d444d}#torinao-both button:hover{background:#2a313c}#torinao-both .views [aria-pressed=true]{background:#f0f6fc;border-color:#f0f6fc;color:#0d1117}#torinao-both .head .where,#torinao-both .made,#torinao-both .wait{color:#9198a1}#torinao-both .note.on{color:#d29922}#torinao-both .apart{background:#4b3500;color:#ffd978}#torinao-both button.due{background:#f0f6fc;border-color:#f0f6fc;color:#0d1117}#torinao-both .room{border-color:#3d444d}}`;

// GitHub has rules like these for the page. With them in it, they also hold where it is opened from a file or another site.
const RULES = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
// GitHub puts this page in as text, where a script does not start by itself. A picture that cannot load starts it.
function page(data: BothData, name: string): string {
  const packed = gzipSync(JSON.stringify(data), { level: 9 }).toString("base64");
  const start = `(${shell})(${JSON.stringify(String(boxed)).replaceAll("<", "\\u003c")})`.replaceAll("</", "<\\/").replaceAll("<!--", "<\\!--");
  return `<!doctype html>
<!-- ${data.sides.map(({ label }) => label).join(" and ")} of "${name}", to click through. Made by torinao compare: https://github.com/Ninjax26/torinao
     Everything is in this file, and it sends nothing anywhere. On GitHub, switch from Code to Preview. -->
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Before and after</title>
<meta http-equiv="Content-Security-Policy" content="${RULES}"></head><body>
<style>${STYLE}</style>
<div id="torinao-both"><p class="wait">Loading both versions</p></div>
<script type="text/plain" id="torinao-data">${packed}</script>
<script type="text/plain" id="torinao-start">${start}</script>
<img hidden alt="" src="data:," onerror="this.remove();var s=document.createElement('script');s.textContent=document.getElementById('torinao-start').textContent;document.body.append(s)">
</body></html>
`;
}

export type Compared = { file: string; bytes: number };
// Two built versions of an app and one recording become one page, in which both can be used at the same time.
export async function makeBoth(root: string, config: Config, name: string, { before, after, out, say, check }: { before?: string; after?: string; out: string; say: (text: string) => void; check?: (html: string) => Promise<void> }): Promise<Compared> {
  const file = resolve(root, out), space = await mkdtemp(join(tmpdir(), "torinao-both-")), texts = new Texts();
  if (!/\.html?$/i.test(out)) throw new ConfigError("--out is the page to make, such as before-after.html.");
  if (before && !existsSync(join(resolve(root, before), "index.html"))) throw new ConfigError(`There is no index.html in ${before}. --before is the folder with the built old version.`);
  try {
    const sides: Side[] = [];
    for (const [label, folder] of [["Before", before], ["After", after]] as const) {
      if (label === "Before" && !before) continue;
      const lines: string[] = [], made = await makeDemo(root, config, name, { build: folder, out: join(space, label.toLowerCase()), say: line => lines.push(line) }).catch((error: Error) => { throw error instanceof ConfigError ? new ConfigError(`${label}: ${error.message}`) : error; });
      if (label === "After") for (const line of lines.slice(1)) say(line.replaceAll(relative(root, space) || space, ""));
      sides.push(await pack(made.folder, made.base, label, texts, say));
    }
    const shot = config.shots.find(shot => shot.name === name)!, html = page({ texts: texts.all, sides, width: variants(shot)[0].size.width }, name), bytes = Buffer.byteLength(html);
    if (bytes > MOST) throw new ConfigError(`The page would be ${mega(bytes)}, and GitHub takes no more than 16 MB. Large pictures, fonts and PDFs are the usual reason.`);
    if (bytes > 8 * 1024 * 1024) say(`Note: the page is ${mega(bytes)}. GitHub shows it only once all of it is there, so it takes a while to open.`);
    await check?.(html);
    await mkdir(dirname(file), { recursive: true }); await writeFile(file, html);
    return { file, bytes };
  } finally { await rm(space, { recursive: true, force: true }).catch(() => {}); }
}
