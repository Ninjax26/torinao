import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parseConfig } from "../dist/config.js";
import { makeDemo } from "../dist/demo.js";

const saved = { about: "", date: "2026-01-02T10:00:00.000Z", local: [], session: [], cookies: [], answers: [] };
async function project() {
  const root = await mkdtemp(join(tmpdir(), "torinao-demo-integrity-test-"));
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "dist/index.html"), "<h1>Original</h1>");
  await writeFile(join(root, "dist/old.txt"), "previous build");
  await writeFile(join(root, "answers.json"), JSON.stringify(saved));
  const config = parseConfig("url: http://localhost:1\nshots:\n  - name: demo\n    answers: answers.json\n");
  const make = (options = {}) => makeDemo(root, config, "demo", { out: "demo-site", say: () => {}, ...options });
  return { root, folder: join(root, "demo-site"), make };
}

test("a regenerated demo refuses to remove user-added or edited files", async () => {
  for (const added of [true, false]) {
    const { folder, make } = await project();
    await make();
    const path = join(folder, added ? "notes.txt" : "index.html");
    await writeFile(path, "keep this local edit");
    await assert.rejects(make(), /changed|added|modified/);
    assert.equal(await readFile(path, "utf8"), "keep this local edit");
  }
});

test("a previous demo remains intact if a new demo fails after copying the app", async () => {
  const { root, folder, make } = await project();
  await make();
  const before = await readFile(join(folder, "index.html"), "utf8");
  const script = await readFile(join(folder, "torinao-demo.js"), "utf8");
  await writeFile(join(root, "dist/index.html"), "<h1>Replacement</h1>");
  await writeFile(join(root, "answers.json"), JSON.stringify({ ...saved, answers: [{ method: "GET", url: "not a URL", status: 200, type: "image/svg+xml", body: "<svg/>" }] }));
  await assert.rejects(make());
  assert.equal(await readFile(join(folder, "index.html"), "utf8"), before);
  assert.equal(await readFile(join(folder, "torinao-demo.js"), "utf8"), script);
  assert.equal(await readFile(join(folder, "old.txt"), "utf8"), "previous build");
});

test("an unmodified demo can be refreshed and old generated assets disappear", async () => {
  const { root, folder, make } = await project();
  await make();
  await mkdir(join(root, "new-build"));
  await writeFile(join(root, "new-build/index.html"), "<h1>Changed</h1>");
  const result = await make({ build: "new-build" });
  assert.equal(result.folder, folder);
  assert.match(await readFile(join(folder, "index.html"), "utf8"), /Changed/);
  assert.ok(!existsSync(join(folder, "old.txt")));
  await make({ build: "new-build" });
});

test("a legacy marked demo without a manifest is left untouched", async () => {
  const { folder, make } = await project();
  await mkdir(folder);
  await writeFile(join(folder, "torinao-demo.js"), "// Made by torinao demo.");
  const note = join(folder, "notes.txt");
  await writeFile(note, "legacy original");
  await assert.rejects(make(), /older|legacy|manifest|inventory/);
  assert.equal(await readFile(note, "utf8"), "legacy original");
});

test("the demo CLI reports a local edit and preserves it", async () => {
  const { root, make, folder } = await project();
  await make();
  await writeFile(join(root, "shots.yml"), "url: http://localhost:1\nshots:\n  - name: demo\n    answers: answers.json\n");
  const path = join(folder, "local.txt");
  await writeFile(path, "keep me");
  await assert.rejects(promisify(execFile)(process.execPath, [fileURLToPath(new URL("../dist/cli.js", import.meta.url)), "demo", "demo"], { cwd: root }), error => error.code === 2 && /changed or added to since/.test(error.stderr));
  assert.equal(await readFile(path, "utf8"), "keep me");
});

test("looking at a demo in Finder or Explorer does not count as a change", async () => {
  const { folder, make } = await project();
  await make(); await writeFile(join(folder, ".DS_Store"), "finder"); await writeFile(join(folder, "Thumbs.db"), "explorer");
  await make(); assert.ok(existsSync(join(folder, "index.html")));
});
