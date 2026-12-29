import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { parse } from "yaml";
import { parseConfig } from "../dist/config.js";
import { init, look, markReadme, nameFor, shotsFile, titleOf, workflowFile } from "../dist/init.js";
import { updateReadme } from "../dist/readme.js";
import { printed, startApp } from "../dist/server.js";

const app = fileURLToPath(new URL("./desk-app.mjs", import.meta.url));
const first = log => printed(log).urls[0] ?? null;
let root; before(async () => { root = await mkdtemp(join(tmpdir(), "torinao-")); }); after(() => rm(root, { recursive: true, force: true }));

test("the address is read from what dev servers print", () => {
  assert.equal(first("  \x1b[32m➜\x1b[39m  Local:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m"), "http://localhost:5173");
  assert.equal(first("- Network: http://192.168.1.4:3000\n- Local: http://0.0.0.0:3000"), "http://localhost:3000");
  assert.equal(first("listening on https://127.0.0.1:8443/app"), "https://localhost:8443");
  assert.equal(first("see https://example.com:80"), null);
  assert.deepEqual(printed("Server running on port 3000\nsupported 4000 times"), { urls: [], guesses: ["http://localhost:3000"] });
  assert.deepEqual(printed("db on port 5432\nAPI http://localhost:4000\nWeb http://localhost:3000 (port 3000)"), { urls: ["http://localhost:4000", "http://localhost:3000"], guesses: ["http://localhost:5432"] });
  for (const line of ["Port 3000 is in use, trying another one...", "Something is already running on port 3000."]) assert.deepEqual(printed(line).guesses, []);
});
test("one command sets up a project, and never touches what is there", async () => {
  await writeFile(join(root, "app.mjs"), (await readFile(app, "utf8")).replace(".listen(Number(process.argv[2]))", ".listen(0, function () { console.log(`ready on http://localhost:${this.address().port}`); })"));
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "desk", scripts: { dev: "node app.mjs", build: "exit 1" } }));
  await writeFile(join(root, "README.md"), "# Desk\n\nHelps people.\n\n## Use\n");
  execFileSync("git", ["init", "-qb", "trunk"], { cwd: root });
  const said = []; await init(root, { action: true }, text => said.push(text));
  const config = parseConfig(await readFile(join(root, "shots.yml"), "utf8"));
  assert.equal(config.start, "npm run dev"); assert.deepEqual(config.shots.map(shot => [shot.name, shot.themes.length]), [["home", 1]]);
  await assert.rejects(fetch(config.url), "the app was stopped");
  assert.match(await readFile(join(root, "shots.yml"), "utf8"), /# - name: done\n {2}# {3}page: \/done/);
  assert.equal(await readFile(join(root, "README.md"), "utf8"), "# Desk\n\nHelps people.\n\n<!-- torinao:home -->\n<!-- /torinao -->\n\n## Use\n");
  assert.deepEqual(parse(await readFile(join(root, ".github/workflows/torinao.yml"), "utf8")).on.push.branches, ["trunk"]);
  await assert.rejects(init(root, { action: true }, () => {}), /already has a shots.yml/);
});
test("a project it cannot start gets a clear answer", async () => {
  const empty = await mkdtemp(join(root, "empty-"));
  assert.equal((await look(empty)).start, undefined);
  await assert.rejects(init(empty, { action: true }, () => {}), /Could not tell how to start/);
});
test("the page is found next to an API, a database, or with only a port to go by", async () => {
  const server = join(root, "both.mjs");
  await writeFile(server, `import{createServer}from"node:http";import{createServer as raw}from"node:net";
const page=process.argv[2]==="page";raw(s=>s.destroy()).listen(0,function(){console.log("database on port "+this.address().port);
createServer((q,r)=>{r.setHeader("content-type","application/json");r.end("{}")}).listen(0,function(){console.log("API http://localhost:"+this.address().port);
if(page)setTimeout(()=>createServer((q,r)=>{r.setHeader("content-type","text/html");r.end("<h1>Page</h1>")}).listen(0,function(){console.log("Server listening on port "+this.address().port)}),600)})})`);
  const page = await startApp(`node "${server}" page`, null, root); try { assert.equal(await (await fetch(page.url)).text(), "<h1>Page</h1>"); } finally { await page.stop(); }
  const api = await startApp(`node "${server}"`, null, root, 20_000, 500); try { assert.equal(await (await fetch(api.url)).text(), "{}"); } finally { await api.stop(); }
});
test("an address wins over a port that was only mentioned", async () => {
  // Another app answers at the port that this one names first.
  const stranger = createServer((_, response) => response.end("stranger")); await new Promise(resolve => stranger.listen(0, resolve));
  const server = join(root, "late.mjs"); await writeFile(server, `import{createServer}from"node:http";console.log("Wanted port ${stranger.address().port}");setTimeout(()=>createServer((q,r)=>r.end("mine")).listen(0,function(){console.log("Local: http://localhost:"+this.address().port)}),900)`);
  const running = await startApp(`node "${server}"`, null, root);
  try { assert.equal(await (await fetch(running.url)).text(), "mine"); } finally { await running.stop(); stranger.closeAllConnections(); stranger.close(); }
});
test("the server behind the shell gets time to clean up", { skip: process.platform === "win32" && "Windows ends a program at once" }, async () => {
  const mark = join(root, "clean"), server = join(root, "slow.mjs");
  await writeFile(server, `import{createServer}from"node:http";import{writeFileSync}from"node:fs";createServer((q,r)=>r.end()).listen(0,function(){console.log("http://localhost:"+this.address().port)});process.on("SIGTERM",()=>setTimeout(()=>{writeFileSync(${JSON.stringify(mark)},"yes"+(process.env.CLAUDECODE??""));process.exit()},700))`);
  process.env.CLAUDECODE = "1";
  const running = await startApp(`node ${server}; true`, null); await running.stop();
  assert.equal(await readFile(mark, "utf8"), "yes");
});
test("the server behind the shell is gone after it is stopped", async () => {
  const server = join(root, "plain.mjs"); await writeFile(server, `import{createServer}from"node:http";createServer((q,r)=>r.end()).listen(0,function(){console.log("http://localhost:"+this.address().port)})`);
  const running = await startApp(`node "${server}" && echo done`, null); assert.ok((await fetch(running.url)).ok); await running.stop();
  let answers = true; for (let i = 0; i < 30 && answers; i++) { answers = await fetch(running.url).then(() => true, () => false); if (answers) await new Promise(resolve => setTimeout(resolve, 100)); }
  assert.equal(answers, false);
});
for (const name of ["SIGINT", "SIGHUP"]) test(`the app does not stay behind when torinao gets ${name}`, { skip: process.platform === "win32" && "Windows has no such signals" }, async () => {
  const server = join(root, "stay.mjs");
  await writeFile(server, `import{createServer}from"node:http";createServer((q,r)=>r.end()).listen(0,function(){console.log("http://localhost:"+this.address().port)});setTimeout(()=>process.exit(),20000)`);
  const child = spawn(process.execPath, ["--input-type=module", "-e", `const { startApp } = await import(${JSON.stringify(new URL("../dist/server.js", import.meta.url).href)}); console.log((await startApp(${JSON.stringify(`node ${server}`)}, null)).url); setInterval(() => {}, 1000);`]);
  const url = String(await new Promise(resolve => child.stdout.once("data", resolve))).trim();
  assert.ok((await fetch(url)).ok);
  const ended = new Promise(resolve => child.once("exit", resolve)); child.kill(name); await ended;
  let running = true;
  for (let i = 0; i < 50 && running; i++) { await new Promise(resolve => setTimeout(resolve, 100)); running = await fetch(url).then(() => true, () => false); }
  assert.equal(running, false);
});
test("the README marker goes below the title and its first paragraph", () => {
  const mark = "<!-- torinao:home -->\n<!-- /torinao -->";
  assert.equal(markReadme(null, "x"), `# x\n\n${mark}\n`);
  assert.equal(markReadme("# A\n## B\n", "x"), `# A\n\n${mark}\n\n## B\n`);
  assert.equal(markReadme("A\n===\n\nWords.\n", "x"), `A\n===\n\nWords.\n\n${mark}\n`);
  assert.equal(markReadme("```sh\n# not a title\n```\nHi\n", "x"), `${mark}\n\n\`\`\`sh\n# not a title\n\`\`\`\nHi\n`);
  assert.ok(!/[^\r]\n/.test(markReadme("# A\r\n\r\nHi\r\n", "x")));
});
test("the project's own title is used for descriptions", () => {
  assert.equal(titleOf("# ConceptGraph\n"), "ConceptGraph");
  assert.equal(titleOf("# 🚀 [My **App**](https://x.y) — a tool\n"), "My App");
  assert.equal(titleOf("```\n# comment\n```\nno title"), null); assert.equal(titleOf(null), null);
});
test("odd names and addresses still give a valid shots.yml", () => {
  const source = shotsFile({ name: "@me/app: \"1\"", manager: "npm", start: "FOO='a: b' npm run dev # x", hide: [] }, "http://localhost:1", { themes: ["light", "dark"], pages: ["/a/b", "/a-b", "/%E2%9C%93", "/x: y"] });
  assert.equal(parseConfig(source).start, "FOO='a: b' npm run dev # x");
  const open = source.replace(/^ {2}# (- name: (?!demo)|  page)/gm, "  $1");
  assert.deepEqual(parseConfig(open).shots.map(shot => shot.name), ["home", "a-b", "page", "x-y"]);
  assert.equal(nameFor("/%"), "page");
});
test("every package manager gets a valid workflow", () => {
  for (const manager of ["npm", "pnpm", "yarn", "bun"]) for (const flag of [true, false]) {
    const { jobs, permissions } = parse(workflowFile(manager, "main", { lock: flag, node: flag, berry: flag && manager === "yarn", pack: flag }));
    assert.deepEqual(permissions, {}); assert.deepEqual(jobs.capture.permissions, { contents: "read" });
    assert.ok(jobs.capture.steps.some(step => step.run?.startsWith(`${manager} `)));
    assert.ok(!jobs.publish.steps.some(step => step.run));
    // Without this, GitHub skips the comment that says which picture could not be taken.
    assert.match(jobs.publish.if, /^\$\{\{ !cancelled\(\) && .* \}\}$/);
  }
});

test("installing torinao in a plain HTML folder keeps the static server fallback", async () => {
  const folder = await mkdtemp(join(root, "html-"));
  await writeFile(join(folder, "index.html"), "<h1>Plain</h1>");
  const original = await look(folder);
  await writeFile(join(folder, "package.json"), JSON.stringify({ devDependencies: { torinao: "*" } }));
  assert.ok(original.start);
  assert.equal((await look(folder)).start, original.start);
  await writeFile(join(folder, "package.json"), JSON.stringify({ scripts: { dev: "vite" } }));
  assert.equal((await look(folder)).start, "npm run dev");
});

test("the generated configuration keeps the chosen README spelling", async () => {
  const folder = await mkdtemp(join(root, "lowercase-")), readme = "readme.md";
  const marker = "<!-- torinao:home -->\n<!-- /torinao -->\n";
  await writeFile(join(folder, readme), marker);
  const source = shotsFile({ name: "Desk", manager: "npm", hide: [] }, "http://localhost:1", { themes: ["light"], pages: [] }, readme);
  const config = parseConfig(source);
  assert.equal(config.readme, readme);
  assert.deepEqual(await updateReadme(config, folder, true), { changed: true, used: ["home"], unknown: [] });
  assert.match(await readFile(join(folder, readme), "utf8"), /src="docs\/shots\/home.png"/);
});

test("init picks the exact on-disk spelling of an existing README", async () => {
  const folder = await mkdtemp(join(root, "init-lowercase-"));
  await writeFile(join(folder, "app.mjs"), 'import {createServer} from "node:http"; createServer((q,r)=>{r.setHeader("content-type","text/html");r.end("<h1>Desk</h1>");}).listen(0,function(){console.log("http://localhost:"+this.address().port)})');
  await writeFile(join(folder, "package.json"), JSON.stringify({ scripts: { dev: "node app.mjs" } }));
  await writeFile(join(folder, "readme.md"), "# Desk\n\nWelcome.\n");
  await init(folder, { action: false }, () => {});
  const config = parseConfig(await readFile(join(folder, "shots.yml"), "utf8"));
  assert.equal(config.readme, "readme.md");
  await updateReadme(config, folder, true);
  assert.match(await readFile(join(folder, "readme.md"), "utf8"), /src="docs\/shots\/home.png"/);
});
