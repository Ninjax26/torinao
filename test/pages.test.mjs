import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { loadConfig, parseConfig } from "../dist/config.js";
import { makeDemo, serveDemo } from "../dist/demo.js";
import { DemoBroken, testDemo } from "../dist/demo-test.js";
import { addressOf, buildFor, pages, repositoryOf } from "../dist/pages.js";
import { launch } from "../dist/browser.js";

const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const git = (root, ...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
const APP = `<!doctype html><html><head><script type="module" src="/assets/app.js"></script></head><body><h1>Tea shop</h1><label>Name <input id="name"></label><button id="add">Add</button><p id="out"></p></body></html>`;
const CODE = `add.onclick = async () => { const answer = await fetch("/api/items", { method: "POST", body: JSON.stringify({ name: document.querySelector("#name").value }) }); out.textContent = answer.ok ? "Saved" : "No luck"; };`;
const RECORDING = { about: "", date: "2026-01-02T10:00:00.000Z", app: "http://localhost:1", local: [], session: [], cookies: [], answers: [{ method: "POST", url: "http://localhost:1/api/items", ask: '{"name":"Milk"}', status: 200, type: "application/json", body: "{}" }] };
const SHOTS = `# My pictures\nurl: http://localhost:1\nshots:\n  - name: shop\n    answers: .torinao/shop.json\n    steps:\n      - type: { into: Name, text: Milk }\n      - click: Add\n      - wait: Saved\n`;

async function project({ shots = SHOTS, app = APP, code = CODE, origin = "https://github.com/Ada/tea.git", pack = { scripts: { build: "tsc -b && vite build" } } } = {}) {
  const root = await mkdtemp(join(tmpdir(), "torinao-pages-"));
  await mkdir(join(root, "dist/assets"), { recursive: true }); await mkdir(join(root, ".torinao"));
  await writeFile(join(root, "dist/index.html"), app); await writeFile(join(root, "dist/assets/app.js"), code);
  await writeFile(join(root, ".torinao/shop.json"), JSON.stringify(RECORDING)); await writeFile(join(root, "shots.yml"), shots);
  await writeFile(join(root, "README.md"), "# Tea\n\nSells tea.\n\n## Use\n"); await writeFile(join(root, "package.json"), JSON.stringify(pack));
  git(root, "init", "-q", "-b", "main"); if (origin) git(root, "remote", "add", "origin", origin);
  const path = join(root, "shots.yml"), config = await loadConfig(path);
  return { root, path, config, shot: config.shots[0] };
}
const cli = (root, ...args) => cliWith({}, root, ...args), cliWith = (env, root, ...args) => { const { status, stdout, stderr } = spawnSync(process.execPath, [CLI, "demo", ...args], { cwd: root, encoding: "utf8", timeout: 90_000, env: { ...process.env, CI: "1", ...env } }); return { status, text: stdout + stderr }; };

test("a repository and its Pages address are read from the remote", () => {
  for (const remote of ["https://github.com/Ada/Tea.git", "git@github.com:Ada/Tea.git", "ssh://git@github.com/Ada/Tea", "https://token@github.com/Ada/Tea/", "git@github.com-work:Ada/Tea.git"]) assert.deepEqual(repositoryOf(remote), { owner: "Ada", name: "Tea" });
  for (const remote of ["", "https://gitlab.com/ada/tea.git", "https://github.com.evil.test/ada/tea", "git@github.com.evil.test:ada/tea", "/srv/tea.git"]) assert.equal(repositoryOf(remote), null);
  assert.equal(addressOf({ owner: "Ada", name: "Tea" }), "https://ada.github.io/Tea/"); assert.equal(addressOf({ owner: "Ada", name: "Ada.github.io" }), "https://ada.github.io/");
});

test("the build is told which folder it lives in, or the user is", async () => {
  const build = async (pack, manager = "npm", files = []) => { const root = await mkdtemp(join(tmpdir(), "torinao-build-")); await writeFile(join(root, "package.json"), JSON.stringify(pack)); for (const file of files) await writeFile(join(root, file), ""); return buildFor(root, manager); };
  assert.deepEqual(await build({ scripts: { build: "tsc -b && vite build" } }), { run: 'npm run build -- --base="$BASE/"', env: "BASE" });
  assert.deepEqual(await build({ scripts: { build: "astro build" } }, "pnpm"), { run: 'pnpm run build --base="$BASE/"', env: "BASE" });
  assert.deepEqual(await build({ scripts: { build: "ng build" } }, "yarn"), { run: 'yarn build --base-href="$BASE/"', env: "BASE" });
  assert.deepEqual(await build({ scripts: { build: "react-scripts build" } }), { run: "npm run build", env: "PUBLIC_URL" });
  assert.deepEqual(await build({ scripts: { build: "next build" }, dependencies: { next: "16" } }), { run: "npm run build", generator: "next" });
  assert.match((await build({ scripts: { build: "next build" }, dependencies: { next: "16" } }, "npm", ["next.config.ts"])).unsure, /basePath/);
  assert.equal((await build({ scripts: { build: "vite build" }, devDependencies: { "@sveltejs/kit": "2" } })).generator, "sveltekit");
  // Added to the end, the option would reach the wrong command.
  assert.ok((await build({ scripts: { build: "vite build && node after.js" } })).unsure); assert.ok((await build({})).unsure);
});

test("--pages writes a workflow, a button and a link, once, and publishes nothing", async () => {
  const { root } = await project(), first = cli(root, "--pages"); assert.equal(first.status, 0, first.text);
  assert.match(first.text, /It works: 3 of 3 steps/); assert.match(first.text, /Nothing is online yet/); assert.match(first.text, /https:\/\/ada\.github\.io\/tea\//);
  const text = await readFile(join(root, ".github/workflows/torinao-demo.yml"), "utf8"), { on, jobs, permissions } = parse(text);
  assert.deepEqual(on.push.branches, ["main"]); assert.deepEqual(permissions, {});
  // The job that runs the build may not write, and the one that may write runs nothing of the project.
  assert.deepEqual(jobs.build.permissions, { contents: "read", pages: "read" }); assert.deepEqual(jobs.deploy.steps.map(step => step.uses), ["actions/deploy-pages@v5"]);
  assert.ok(jobs.build.steps.some(step => step.run === 'npm run build -- --base="$BASE/"')); assert.deepEqual(jobs.build.steps.at(-1), { uses: "Ninjax26/torinao/demo@v0", with: { name: "shop", at: "${{ steps.pages.outputs.base_path }}/" } });
  const readme = await readFile(join(root, "README.md"), "utf8"); assert.match(readme, /^# Tea\n\nSells tea\.\n\n<a href="https:\/\/ada\.github\.io\/tea\/"><img alt="Try the live demo" src="docs\/shots\/live-demo\.svg" height="40"><\/a>\n\n## Use/);
  assert.ok(existsSync(join(root, "docs/shots/live-demo.svg")));
  const shots = await readFile(join(root, "shots.yml"), "utf8"); assert.match(shots, /^# My pictures/); assert.equal(parseConfig(shots).demo.link, "https://github.com/Ada/tea");
  await writeFile(join(root, ".github/workflows/torinao-demo.yml"), text + "# mine\n"); await writeFile(join(root, "shots.yml"), shots.replace("demo:", "  - name: other\n    answers: .torinao/shop.json\ndemo:"));
  const other = cli(root, "other", "--pages"); assert.equal(other.status, 2); assert.match(other.text, /already puts "shop" online/);
  const again = cli(root, "shop", "--pages"); assert.equal(again.status, 0, again.text); assert.match(again.text, /already there/);
  assert.equal(await readFile(join(root, "README.md"), "utf8"), readme); assert.match(await readFile(join(root, ".github/workflows/torinao-demo.yml"), "utf8"), /# mine/);
});

test("a folder given with --build is used on GitHub as well", async () => {
  const made = await project(), { root } = made; await rename(join(root, "dist"), join(root, "custom output"));
  const first = cli(root, "--pages", "--build", "custom output"); assert.equal(first.status, 0, first.text); assert.match(first.text, /demo shop --at \/tea\/ --build "custom output"/);
  const step = () => readFile(join(root, ".github/workflows/torinao-demo.yml"), "utf8").then(text => parse(text).jobs.build.steps.at(-1).with);
  assert.equal((await step()).build, "custom output");
  // What GitHub runs then: the same command, with what the workflow hands to it.
  const there = await step(), run = cli(root, there.name, "--at", "/", "--out", "online", "--build", there.build); assert.equal(run.status, 0, run.text);
  assert.equal(cli(root, "--pages", "--build", "./custom output/").status, 0);
  const other = cli(root, "--pages", "--build", "elsewhere"); assert.equal(other.status, 2); assert.match(other.text, /does not use the folder elsewhere/);
  await assert.rejects(pages(root, made.path, made.config, made.shot, { build: tmpdir() }), /outside this project/);
  const plain = await project(); assert.match(cli(plain.root, "--pages", "--no-test").text, /GitHub always tries it/); assert.equal(parse(await readFile(join(plain.root, ".github/workflows/torinao-demo.yml"), "utf8")).jobs.build.steps.at(-1).with.build, undefined);
});

test("--pages never replaces another site, and changes nothing when it cannot work", async () => {
  const refused = async (made, why) => { await assert.rejects(pages(made.root, made.path, made.config, made.shot), why); assert.ok(!existsSync(join(made.root, "demo-site"))); };
  await refused(await project({ origin: "" }), /GitHub address as its origin/); await refused(await project({ origin: "https://gitlab.com/ada/tea.git" }), /GitHub address/);
  const site = await project(); await mkdir(join(site.root, ".github/workflows"), { recursive: true }); await writeFile(join(site.root, ".github/workflows/docs.yml"), "steps:\n  - uses: actions/deploy-pages@v5\n");
  await refused(site, /docs\.yml already does that[\s\S]*--at \/tea\/demo\//);
  const named = await project(); await writeFile(join(named.root, "CNAME"), "tea.example"); await refused(named, /CNAME/);
  const hidden = await project(); await writeFile(join(hidden.root, ".gitignore"), ".torinao\n"); await refused(hidden, /ignored by git/);
  const inside = await project(); await mkdir(join(inside.root, "app")); await writeFile(join(inside.root, "app/shots.yml"), SHOTS);
  await assert.rejects(pages(join(inside.root, "app"), join(inside.root, "app/shots.yml"), inside.config, inside.shot), /bigger repository/);
});

test("a demo that does not work does not replace the one that does", async () => {
  const { root } = await project(); assert.equal(cli(root).status, 0); const before = await readFile(join(root, "demo-site/index.html"), "utf8");
  await writeFile(join(root, "dist/index.html"), APP.replace(">Add<", ">Store<").replace("Tea shop", "New shop"));
  const failed = cli(root); assert.equal(failed.status, 2); assert.match(failed.text, /step 2 \(click: Add\): could not find "Add"[\s\S]*Store/);
  assert.equal(await readFile(join(root, "demo-site/index.html"), "utf8"), before);
  const forced = cli(root, "--no-test"); assert.equal(forced.status, 0, forced.text); assert.match(await readFile(join(root, "demo-site/index.html"), "utf8"), /New shop/);
});

test("the command ends when the browser does not start", async () => {
  const { root } = await project(), here = cliWith({ TORINAO_CHANNEL: "no-such-browser" }, root); assert.equal(here.status, 0, here.text); assert.match(here.text, /could not be tried here/); assert.ok(existsSync(join(root, "demo-site/index.html")));
  // Before it goes online, a demo has to be tried.
  assert.equal(cliWith({ TORINAO_CHANNEL: "no-such-browser" }, root, "--at", "/").status, 2);
});

test("trying a demo says what was missing, and finds a page that stays empty", async () => {
  const attempt = async options => { const { root, config } = await project(options); return makeDemo(root, config, "shop", { out: "demo-site", say: () => {}, check: async (folder, base, shot) => { result = await testDemo(folder, base, shot, root); } }); }; let result;
  await assert.rejects(attempt({ shots: SHOTS.replace("text: Milk", "text: Beer").replace("wait: Saved", "click: Saved") }), error => error instanceof DemoBroken && /step 3/.test(error.message) && /was not recorded: POST \/api\/items/.test(error.message));
  await assert.rejects(attempt({ app: '<!doctype html><html><head><script type="module" src="/assets/app.js"></script></head><body><div id="root"></div></body></html>', code: 'throw new Error("no root")' }), /first page stays empty[\s\S]*no root/);
  await attempt({ code: `fetch("/api/extra").catch(() => {});${CODE}` }); assert.deepEqual(result, { steps: 3, missed: ["GET /api/extra"], outside: [], unsure: [] });
});

test("strict keeps a demo from being saved when a step could be about something else", async () => {
  const two = { app: APP.replace("<button", "<button>Add</button><button") }, loose = await project(two), said = cli(loose.root); assert.match(said.text, /step 3 \(wait: Saved\)[\s\S]*Perhaps this is why: step 2 \(click: Add\) fits 2 things/); assert.equal(said.status, 2);
  const strict = await project({ ...two, shots: "strict: true\n" + SHOTS }), refused = cli(strict.root); assert.equal(refused.status, 2); assert.match(refused.text, /"Add" fits 2 things/); assert.ok(!existsSync(join(strict.root, "demo-site")));
  const clear = await project({ ...two, app: two.app.replace('id="add"', 'id="add" data-testid="add"'), shots: "strict: true\n" + SHOTS.replace("click: Add", 'click: css=[data-testid="add"]') }), fine = cli(clear.root); assert.equal(fine.status, 0, fine.text);
});

test("--at refuses a build for another folder, and accepts one that works anywhere", async () => {
  const wrong = await project(), refused = cli(wrong.root, "--at", "/tea/"); assert.equal(refused.status, 2); assert.match(refused.text, /demo will be at \/tea\/, but your build expects to live at \//);
  const right = await project({ app: APP.replace("/assets", "/tea/assets") }); assert.match(cli(right.root, "--at", "/tea/").text, /3 of 3/);
  const any = await project({ app: APP.replace("/assets", "./assets") }); assert.match(cli(any.root, "--at", "/tea/").text, /3 of 3/);
  // A page that loads no files does not say where it was made to live.
  const bare = await project({ app: APP.replace(/<script.*?<\/script>/, "").replace("</body>", `<script>${CODE}</script></body>`) }); assert.match(cli(bare.root, "--at", "/tea/").text, /3 of 3/);
  assert.match(cli(right.root, "--at", "tea").text, /a \/ on both ends/);
});

test("the label links to the owner, and the credit can be left out", async () => {
  const links = async demo => {
    const { root, config } = await project({ shots: SHOTS + demo }), made = await makeDemo(root, config, "shop", { out: "demo-site", say: () => {} }), site = await serveDemo(made.folder, made.base), browser = await launch();
    try { const page = await browser.newPage(); await page.goto(site.url); return await page.evaluate(() => [...document.querySelector("torinao-demo").shadowRoot.querySelectorAll("a")].map(link => `${link.textContent} ${link.getAttribute("href")} ${link.rel}`)); } finally { await browser.close(); site.close(); }
  };
  const ours = "Made with Torinao https://github.com/Ninjax26/torinao noopener";
  assert.deepEqual(await links(""), [ours]); assert.deepEqual(await links("demo: { link: https://github.com/ada/tea }\n"), ["Source code https://github.com/ada/tea noopener", ours]);
  assert.deepEqual(await links('demo: { link: "https://tea.example/?a=1&b=<x>", text: "Buy <b>tea</b>", credit: false }\n'), ["Buy <b>tea</b> https://tea.example/?a=1&b=<x> noopener"]);
  for (const [demo, why] of [["demo: { link: 'javascript:alert(1)' }", /http/], ["demo: { text: Hi }", /needs a link/], ["demo: { link: https://a.test, text: 'a text that is much too long for it' }", /30 characters/], ["demo: { credit: 1 }", /true or false/], ["demo: { url: x }", /unknown setting/]]) assert.throws(() => parseConfig(SHOTS + demo), why);
});

test("--pages preserves a custom build folder for CI", async () => {
  const { root } = await project({ app: APP.replace("/assets", "/tea/assets") });
  await rename(join(root, "dist"), join(root, "custom output"));
  const first = cli(root, "--pages", "--build", "custom output", "--no-test"); assert.equal(first.status, 0, first.text);
  const { jobs } = parse(await readFile(join(root, ".github/workflows/torinao-demo.yml"), "utf8")); assert.equal(jobs.build.steps.at(-1).with.build, "custom output");
  const second = cli(root, "--at", "/tea/", "--build", jobs.build.steps.at(-1).with.build, "--out", "ci-demo", "--no-test"); assert.equal(second.status, 0, second.text);
});
