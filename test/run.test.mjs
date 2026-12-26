import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { parseConfig } from "../dist/config.js";
import { run } from "../dist/run.js";

const app = fileURLToPath(new URL("./restless-app.mjs", import.meta.url));
let root, port;
before(async () => {
  root = await mkdtemp(join(tmpdir(), "torinao-"));
  port = await new Promise(resolve => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
});
after(() => rm(root, { recursive: true, force: true }));
const config = (box = "#c33", shots = "  - name: home\n    themes: [light, dark]") =>
  parseConfig(`start: PORT=${port} BOX='${box}' node ${app}\nurl: http://localhost:${port}\nscale: 1\nviewport: 700x600\nshots:\n${shots}`);

test("a restless page gives byte-identical pictures", async () => {
  const first = await run(config(), root);
  assert.deepEqual(first.map(r => [r.file, r.reason, r.steady]), [["docs/shots/home-light.png", "new", true], ["docs/shots/home-dark.png", "new", true]]);
  const saved = await readFile(join(root, first[0].file));
  for (let i = 0; i < 4; i++) assert.deepEqual((await run(config(), root)).map(r => r.share), [0, 0], `run ${i + 2}`);
  assert.ok(saved.equals(await readFile(join(root, first[0].file))));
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
test("an app that crashes shows its output", async () => {
  await assert.rejects(run(parseConfig(`start: "echo out of coffee; exit 3"\nurl: http://localhost:${port}\nshots:\n  - name: a`), root), /out of coffee/);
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
