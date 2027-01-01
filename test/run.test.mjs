import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { parseConfig } from "../dist/config.js";
import { run, turns } from "../dist/run.js";

const exec = promisify(execFile), cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const app = fileURLToPath(new URL("./restless-app.mjs", import.meta.url));
let root, port;
before(async () => {
  root = await mkdtemp(join(tmpdir(), "torinao-"));
  port = await new Promise(resolve => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
});
after(() => rm(root, { recursive: true, force: true }));
const config = (box = "#c33", shots = "  - name: home\n    themes: [light, dark]") =>
  parseConfig(`start: node ${app} ${port} "${box}"\nurl: http://localhost:${port}\nscale: 1\nviewport: 700x600\nshots:\n${shots}`);

test("a restless page gives byte-identical pictures", async () => {
  const first = await run(config(), root);
  assert.deepEqual(first.map(r => [r.file, r.reason, r.steady]), [["docs/shots/home-light.png", "new", true], ["docs/shots/home-dark.png", "new", true]]);
  const saved = await readFile(join(root, first[0].file));
  for (let i = 0; i < 4; i++) assert.deepEqual((await run(config(), root)).map(r => r.share), [0, 0], `run ${i + 2}`);
  assert.ok(saved.equals(await readFile(join(root, first[0].file))));
});
test("many pictures at once are the same as one after another, and are told in order", async () => {
  const many = atOnce => ({ ...config("#c33", ["a", "b", "c"].map((name, i) => `  - name: many-${name}\n    themes: [light, dark]\n    page: /?data=${["", "slow", "ready"][i]}`).join("\n")), atOnce });
  const first = (await run(many(1), root)).map(r => r.file);
  for (const atOnce of [8, 3]) { const told = []; const again = await run(many(atOnce), root, { onResult: r => told.push(r.file) }); assert.deepEqual(again.map(r => [r.file, r.share]), first.map(file => [file, 0])); assert.deepEqual(told, first); }
});
test("when the browser dies, every picture that is missing is named", { skip: process.platform === "win32" }, async () => {
  const many = { ...config("#c33", Array.from({ length: 6 }, (_, i) => `  - name: dies-${i}`).join("\n")), atOnce: 2 }, launched = chromium.launch; let mine;
  chromium.launch = async (...input) => mine = await launched.apply(chromium, input);
  try {
    const error = await run(many, root, { write: false, onResult: () => { void mine.close(); } }).then(() => null, error => error);
    assert.equal(error.results.length + error.failures.length, 6); assert.ok(error.failures.length >= 4); assert.match(error.message, /The browser stopped before this was done[^]*atOnce: 1/);
  } finally { chromium.launch = launched; }
});
test("a film on the real server has the app to itself", () => {
  const job = (name, more = {}) => ({ file: name, shot: { name, ...more } }), names = jobs => turns(jobs).map(group => group.map(({ file }) => file).join(" "));
  assert.deepEqual(names([job("a"), job("b"), job("c"), job("live", { steps: [] }), job("live2", { steps: [] }), job("saved", { steps: [], answers: "x.json" }), job("d")]), ["a", "b c", "live", "live2", "saved d"]);
  assert.deepEqual(names([job("live", { steps: [] }), job("a"), job("b")]), ["live", "a b"]); assert.deepEqual(names([]), []);
});
test("the app is stopped afterwards", async () => { await assert.rejects(fetch(`http://localhost:${port}`)); });
test("a fetch started by the simulated clock finishes before capture", async () => {
  const label = mode => config("#c33", `  - name: label\n    page: /?data=${mode}\n    selector: "#late"`);
  await run(label("ready"), root);
  const [result] = await run(label("slow"), root, { write: false });
  assert.equal(result.share, 0);
  assert.equal(result.changed, false);
});
test("check notices a real change and saves nothing", async () => {
  const path = join(root, "docs/shots/home-light.png"), { mtimeMs } = await stat(path);
  const results = await run(config("#3a3"), root, { write: false });
  assert.ok(results.every(r => r.changed && r.reason === "pixels"));
  assert.equal((await stat(path)).mtimeMs, mtimeMs);
});
test("a real change is saved", async () => {
  assert.ok((await run(config("#3a3"), root)).every(r => r.changed));
  assert.ok((await run(config("#3a3"), root)).every(r => !r.changed));
});
test("broken pages and selectors fail with the shot's name", async () => {
  await assert.rejects(run(config("#c33", "  - name: gone\n    page: /missing"), root), /Shot "gone".*404/);
  await assert.rejects(run(config("#c33", "  - name: sel\n    selector: .nope"), root), /Nothing on \/ matches/);
});
test("a shot that fails does not stop the ones after it", async () => {
  const taken = [], error = await run(config("#c33", "  - name: gone\n    page: /missing\n  - name: fine"), root, { onResult: ({ file }) => taken.push(file) }).then(() => null, error => error);
  assert.deepEqual(taken, ["docs/shots/fine.png"]); assert.deepEqual([error.failures.length, error.results.length], [1, 1]);
});
test("an app that crashes shows its output", async () => {
  await assert.rejects(run(parseConfig(`start: "echo out of coffee&& exit 3"\nurl: http://localhost:${port}\nshots:\n  - name: a`), root), /out of coffee/);
});
test("redacted text really is gone from the picture", async () => {
  // With the text removed, a page with other secret text of the same size gives the same picture.
  const shot = secret => config("#c33", `  - name: secret\n    page: /?secret=${secret}\n    selector: "#secret"\n    redact: ["#secret"]`);
  await run(shot("AAAA1111"), root);
  assert.equal((await run(shot("ZQXW9876"), root, { write: false }))[0].share, 0);
});
test("pictures from another system are noticed, then replaced together", async () => {
  await run(config(), root);
  const path = join(root, "docs/shots/torinao.json"), here = await readFile(path, "utf8");
  await writeFile(path, JSON.stringify({ system: "other-os", browser: "chromium 1" }));
  let moved = 0; const onMoved = () => { moved++; };
  await run(config(), root, { write: false, onMoved });
  assert.equal(moved, 1); assert.match(await readFile(path, "utf8"), /other-os/);
  await run(config(), root, { onMoved }); await run(config(), root, { onMoved });
  assert.equal(moved, 2); assert.equal(await readFile(path, "utf8"), here);
});


test("pictures from another system are replaced together or not at all", async () => {
  const path = join(root, "integrity.yml"), out = "docs/integrity";
  const shots = `  - name: home\n    themes: [light, dark]`;
  const setup = async (color, all = shots, output = out) => {
    await writeFile(path, `start: node ${app} ${port} "${color}"\nurl: http://localhost:${port}\nscale: 1\nviewport: 700x600\nout: ${output}\nreadme: false\nshots:\n${all}`);
  };
  const invoke = () => exec(process.execPath, [cli, "-c", path], { cwd: root });
  await setup("#c33");
  await invoke();
  const files = ["home-light.png", "home-dark.png", "torinao.json"].map(file => join(root, out, file));
  // Force recapture of the entire set, as on another OS or Chromium version.
  await writeFile(files[2], JSON.stringify({ system: "other-os", browser: "chromium 1" }));
  const previous = await Promise.all(files.map(file => readFile(file)));
  const broken = `${shots}\n  - name: bad\n    page: /missing`;
  await setup("#3a3", broken);
  await assert.rejects(invoke(), error => error.code === 2 && /Shot "bad".*404/.test(error.stderr) && /Nothing was saved\. The old pictures were taken on another system/.test(error.stdout));
  for (const [i, file] of files.entries()) assert.ok(previous[i].equals(await readFile(file)), `${file} must not be replaced by a failed run`);
  // On the same system, the ones that could be taken are saved. Only the broken one is left out.
  await setup("#3a3", broken, "docs/first");
  await assert.rejects(invoke(), error => error.code === 2 && /2 of 2 saved/.test(error.stdout));
  await stat(join(root, "docs/first/home-light.png")); await assert.rejects(stat(join(root, "docs/first/bad.png")), { code: "ENOENT" });
  // A later complete run does update the set and its platform stamp.
  await setup("#3a3");
  await invoke();
  for (const [i, file] of files.entries()) assert.ok(!previous[i].equals(await readFile(file)), `${file} should update after a successful run`);
});
