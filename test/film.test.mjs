import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { parseConfig } from "../dist/config.js";
import { toFrames } from "../dist/frames.js";
import { run } from "../dist/run.js";

const app = fileURLToPath(new URL("./desk-app.mjs", import.meta.url));
let root, port;
before(async () => {
  root = await mkdtemp(join(tmpdir(), "torinao-"));
  port = await new Promise(resolve => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
});
after(() => rm(root, { recursive: true, force: true }));
const config = (extra = "", name = "Ada", steps = "") => parseConfig(`start: node ${app} ${port}
url: http://localhost:${port}
viewport: 800x500
redact: [".email"]
shots:
  - name: refund
${extra}    steps:
${steps || `      - type: { into: Customer, text: ${name} }
      - click: Find refund
      - wait: Refund ready
      - click: Finish the case
      - wait: All done`}`);

for (const format of ["gif", "webp"]) test(`a ${format} film is the same every time, and notices a real change`, async () => {
  const extra = `    format: ${format}\n    zoom: ${format === "webp"}\n`;
  const [first] = await run(config(extra), root);
  assert.equal(first.file, `docs/shots/refund.${format}`); assert.deepEqual(first.unredacted, []);
  const saved = await readFile(join(root, first.file));
  assert.equal(saved.subarray(0, 4).toString(), format === "gif" ? "GIF8" : "RIFF");
  assert.ok(saved.length < 1_500_000, `${saved.length} bytes`);
  for (let i = 0; i < 3; i++) { const [again] = await run(config(extra), root); assert.deepEqual([again.changed, again.share], [false, 0]); }
  const [other] = await run(config(extra, "Bob"), root, { write: false });
  assert.ok(other.changed);
});
test("a step that cannot be done says which one", async () => {
  await assert.rejects(run(config("", "", "      - click: Find refund\n      - click: Launch rocket"), root), /Shot "refund".*step 2 \(click: Launch rocket\): could not find/);
});
test("a renamed button is pointed out, unless parts of the page are covered", async () => {
  const steps = "      - click: Find a refund\n";
  const bare = parseConfig(`start: node ${app} ${port}\nurl: http://localhost:${port}\nviewport: 800x500\nshots:\n  - name: refund\n    steps:\n${steps}`);
  await assert.rejects(run(bare, root), /could not find "Find a refund" on the page\. Did you mean "Find refund"/);
  await assert.rejects(run(config("", "", steps), root), error => { assert.match(error.message, /could not find "Find a refund" on the page\.$/); return true; });
});
test("a button that moved into a menu is told apart from one that is gone", async () => {
  const menu = steps => config("    page: /menu\n", "", steps);
  await assert.rejects(run(menu("      - click: Export"), root), /step 1 \(click: Export\): "Export" is there, but hidden\. If it is inside a menu, add a step before/);
  const [first] = await run(menu("      - click: Actions\n      - click: Export\n      - wait: Saved"), root); assert.ok(first.steady);
});
for (const target of ["Open in a tab", "Pop up"]) test(`a page that opens in a new tab is filmed: ${target}`, async () => {
  const settings = config("    page: /tabs\n", "", `      - click: ${target}\n      - wait: All done`), [first] = await run(settings, root); assert.ok(first.steady);
  const [again] = await run(settings, root); assert.deepEqual([again.changed, again.share], [false, 0]);
});
test("colours, dates and sliders are set without the browser's own picker", async () => {
  const steps = `      - type: { into: Paint, text: "#1F8A4C" }\n      - type: { into: Due, text: "2025-01-31" }\n      - wait: Due 2025-01-31\n      - type: { into: Size, text: "7" }\n      - wait: Size 7`;
  const [first] = await run(config("    page: /tabs\n", "", steps), root); assert.ok(first.steady);
  await assert.rejects(run(config("    page: /tabs\n", "", `      - type: { into: Paint, text: greenish }`), root), /"greenish" does not fit a color field\. It takes text such as #1f8a4c/);
  await assert.rejects(run(config("    page: /tabs\n", "", `      - type: { into: Size, text: "70" }`), root), /"70" does not fit a range field/);
});
test("something that appears after a fade is there when the picture is taken", async () => {
  const { chromium } = await import("playwright"), { openStage } = await import("../dist/stage.js"), { variants } = await import("../dist/config.js"), { startApp } = await import("../dist/server.js");
  const settings = parseConfig(`url: http://localhost:${port}\nshots:\n  - name: fade\n    page: /fade`), running = await startApp(`node ${app} ${port}`, settings.url);
  let browser;
  try {
    // Inside the try, so the app is stopped, and the tests can end, when no browser starts.
    browser = await chromium.launch({ channel: process.env.TORINAO_CHANNEL || undefined });
    const stage = await openStage(browser, settings, settings.shots[0], variants(settings.shots[0])[0]);
    await stage.page.click("#next"); await stage.settle(600, 2); await stage.take();
    assert.deepEqual(await stage.page.evaluate(() => [now.textContent, getComputedStyle(now).opacity]), ["Second", "1"]);
  } finally { await browser?.close(); await running.stop(); }
});
test("the camera stays inside the page and the cursor ends on its target", () => {
  const frames = toFrames([{ kind: "hold", scene: 0, ms: 500 }, { kind: "hold", scene: 0, ms: 500 }, { kind: "look", scene: 0, at: { x: 790, y: 5 } }, { kind: "travel", scene: 0, to: { x: 790, y: 5 } }, { kind: "press", scene: 0 }], { width: 800, height: 500 }, false);
  assert.equal(frames[0].ms, 1000);
  assert.deepEqual(frames.at(-1).cursor, { x: 790, y: 5 });
  for (const { camera } of frames) { assert.ok(camera.x + 400 / camera.zoom <= 800.001); assert.ok(camera.y - 250 / camera.zoom >= -.001); }
});

test("a type step clears an input during the film and preserves whitespace", async () => {
  const { chromium } = await import("playwright"), { openStage } = await import("../dist/stage.js"), { variants } = await import("../dist/config.js"), { startApp } = await import("../dist/server.js"), { record } = await import("../dist/record.js");
  const settings = config("", "", '      - type: { into: Customer, text: " Ada " }\n      - type: { into: Customer, text: "" }');
  const running = await startApp(settings.start, settings.url);
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.TORINAO_CHANNEL || undefined });
    const shot = settings.shots[0], variant = variants(shot)[0], stage = await openStage(browser, settings, shot, variant);
    try {
      const values = [];
      await stage.page.getByRole("textbox", { name: "Customer" }).evaluate(el => { el.addEventListener("input", () => { (window.seenValues ??= []).push(el.value); }); });
      await record(stage, shot, variant);
      values.push(...await stage.page.evaluate(() => window.seenValues));
      assert.ok(values.includes(" Ada "));
      assert.equal(values.at(-1), "");
      assert.equal(await stage.page.getByRole("textbox", { name: "Customer" }).inputValue(), "");
    } finally { await stage.close(); }
  } finally { await browser?.close(); await running.stop(); }
});
