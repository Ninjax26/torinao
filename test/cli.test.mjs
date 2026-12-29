import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const cli = new URL("../dist/cli.js", import.meta.url), fake = new URL("./no-browser.mjs", import.meta.url).href;
let root, server, url;
before(async () => {
  root = await mkdtemp(join(tmpdir(), "torinao-"));
  server = createServer((_, response) => response.end("hi")); await new Promise(resolve => server.listen(0, "127.0.0.1", resolve)); url = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await rm(root, { recursive: true, force: true }); });
const project = async shots => { const folder = await mkdtemp(join(root, "p-")); if (shots) await writeFile(join(folder, "shots.yml"), `url: ${url}\nshots:\n${shots}`); return folder; };
const torinao = (cwd, ...args) => new Promise(resolve => { const child = execFile(process.execPath, ["--import", fake, cli.pathname.replace(/^\/(\w:)/, "$1"), ...args], { cwd }, (error, out, err) => resolve({ code: error?.code ?? 0, out, err })); child.stdin.end(); });
const TWO = "  - name: broken\n    page: /broken\n    themes: [light, dark]\n  - name: home\n  - name: menu\n";

test("the version, and small mistakes in a command, get a short answer", async () => {
  const folder = await project(TWO), { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal((await torinao(folder, "--version")).out.trim(), version);
  for (const [args, message] of [[["chek"], /^Unknown command "chek"\. Did you mean "check"\?/], [["home"], /To take only that picture: torinao run home/], [["--biuld", "x"], /^Unknown option --biuld\. Did you mean "--build"\?/], [["run", "hoem"], /no shot called "hoem"\. Did you mean "home"\?/], [["check", "zzz"], /There are: broken, home, menu/], [["run", "home", "menu"], /One name is enough/], [["init", "x"], /init takes no name/]]) {
    const { code, err } = await torinao(folder, ...args);
    assert.equal(code, 2, args.join(" ")); assert.match(err, message); assert.ok(err.length < 300, err);
  }
});
test("nothing is downloaded before it is clear that there is something to do", async () => {
  const empty = await project(), full = await project(TWO);
  for (const [folder, args, message] of [[empty, ["init"], /Could not tell how to start/], [full, ["init"], /already has a shots.yml/], [empty, ["record", "film"], /There is no shots.yml yet/], [full, ["record", "home"], /already has a shot called/], [full, ["record", "film"], /run it yourself in a terminal/], [empty, [], /Could not find/]]) {
    if (process.platform === "win32" && args[0] === "record") continue;
    const { code, out, err } = await torinao(folder, ...args);
    assert.equal(code, 2); assert.match(err, message); assert.ok(!out.includes("browser asked for"), args.join(" "));
  }
  assert.match((await torinao(full)).out, /browser asked for/);
});
test("one shot that fails does not stop the others", async () => {
  const folder = await project(TWO); await writeFile(join(folder, "README.md"), "<!-- torinao:broken --><!-- /torinao -->\n<!-- torinao:home --><!-- /torinao -->\n");
  const { code, out, err } = await torinao(folder);
  assert.equal(code, 2); assert.match(out, /failed +broken-light\.png\n +failed +broken-dark\.png\n +new +docs\/shots\/home\.png/); assert.match(out, /2 of 2 saved/);
  assert.equal(err.trim(), '2 could not be taken:\n\nShot "broken" (broken-light.png, broken-dark.png): step 2 (click: Send): could not find it.');
  assert.ok(existsSync(join(folder, "docs/shots/menu.png")));
  const readme = await readFile(join(folder, "README.md"), "utf8"); assert.match(readme, /^<!-- torinao:broken --><!-- \/torinao -->\n<!-- torinao:home -->\n<img /);
  assert.equal((await torinao(folder, "check")).code, 2, "a failure is not the same as a picture that is out of date");
});
test("one shot can be taken by itself", async () => {
  const folder = await project(TWO), { code, out } = await torinao(folder, "run", "home");
  assert.equal(code, 0); assert.match(out, /1 of 1 saved/); assert.ok(existsSync(join(folder, "docs/shots/home.png")) && !existsSync(join(folder, "docs/shots/menu.png")));
  assert.equal((await torinao(folder, "check", "home")).code, 0); assert.equal((await torinao(folder, "check", "menu")).code, 1);
});
test("pictures from another system are only called replaced when all of them are", async () => {
  const folder = await project("  - name: home\n  - name: menu\n"), path = join(folder, "docs/shots/torinao.json"), other = '{"system":"other-os","browser":"chromium 1"}';
  await torinao(folder); const here = await readFile(path, "utf8"); await writeFile(path, other);
  assert.match((await torinao(folder, "run", "home")).out, /taken on other-os/); assert.equal(await readFile(path, "utf8"), other);
  await torinao(folder); assert.equal(await readFile(path, "utf8"), here);
});
