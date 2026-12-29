import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { cleanAgain, cleanFiles } from "../dist/again.js";
import { REMOVED } from "../dist/clean.js";
import { parseConfig } from "../dist/config.js";
import { makeDemo } from "../dist/demo.js";

let root; before(async () => { root = await mkdtemp(join(tmpdir(), "torinao-")); }); after(() => rm(root, { recursive: true, force: true }));
const answer = (path, body, more = {}) => ({ method: "GET", url: `https://app.test${path}`, status: 200, type: "application/json", body: typeof body === "string" ? body : JSON.stringify(body), ...more });
// What 0.6.1 left in a file.
const old = () => ({
  about: "Made by torinao record.", date: "2026-12-20T10:00:00.000Z", local: [{ name: "theme", value: "dark" }, { name: "settings", value: '[{"key":"api_token","value":"t-77"}]' }], session: [], cookies: [],
  answers: [
    answer("/api/me", { name: "Ada Lovelace", email: "person1@example.com", id: "8c5b1a3e-1111-4222-8333-444455556666", token: REMOVED }),
    answer("/api/settings", [{ key: "password", value: "hunter2-hunter2" }, { key: "theme", value: "dark" }]),
    answer("/api/log", "started with hunter2-hunter2", { type: "text/plain" }),
    answer("/api/face", Buffer.from("PNG hunter2").toString("base64"), { type: "image/png", binary: true }),
    answer("/api/search", { hits: [] }, { method: "POST", ask: '{"q":"tea","by":"new@corp.io"}' }),
  ],
  sockets: [{ url: "wss://app.test/live", messages: [{ from: "app", text: '{"headers":[["x-api-key","k-12"]]}' }, { from: "server", text: '{"ok":true}', ms: 5, after: 4 }] }],
});

test("a recording from an older version is cleaned with the rules of today, and nothing else changes", () => {
  const source = old(), { file, places } = cleanAgain(source), next = JSON.parse(file);
  assert.deepEqual(places, ["GET /api/settings", "GET /api/log", "POST /api/search", "LIVE /live", "KEPT IN THE BROWSER settings"]);
  assert.ok(!/hunter2|t-77|k-12|corp\.io/.test(file)); assert.match(next.answers[4].ask, /person2@example\.com/, "person1 is someone else");
  assert.deepEqual([next.answers[0], next.answers[3], next.sockets[0].messages[1], next.local[0]], [source.answers[0], source.answers[3], source.sockets[0].messages[1], source.local[0]]);
  assert.deepEqual(source, old()); assert.deepEqual(cleanAgain(next), { file, places: [] });
});
test("spaces in what the server sent are no reason to warn", () => {
  const source = { ...old(), local: [{ name: "state", value: '{ "open": true, "list": "[1, 2]" }' }], sockets: [], answers: [
    answer("/a", '{ "name": "Ada",  "n": 1.0 }'), answer("/b", '{"type": "start", "n": 1}\n{"type": "end", "text": "ok"}\n', { type: "application/x-ndjson" }), answer("/c", 'data: {"a": 1}\n\ndata: {"a": 2}\n\n', { type: "text/event-stream" }), answer("/d", "plain  text { }")] };
  assert.deepEqual(cleanAgain(source).places, []);
  source.answers[1].body = '{"type": "start"}\n{"password": "hunter2"}\n'; const { file, places } = cleanAgain(source); assert.deepEqual(places, ["GET /b"]); assert.ok(!file.includes("hunter2"));
});
test("torinao clean says where, never what, and leaves a clean file alone", async () => {
  await mkdir(join(root, ".torinao"), { recursive: true }); const path = join(root, ".torinao/work.json"); await writeFile(path, JSON.stringify(old()));
  const config = parseConfig("url: https://app.test\nshots:\n  - name: home\n  - name: work\n    answers: .torinao/work.json\n    steps: [{ click: Go }]\n"), said = [], say = text => said.push(text);
  await cleanFiles(root, config, undefined, say);
  assert.match(said.join("\n"), /cleaned in 5 places:\n {2}GET \/api\/settings\n[\s\S]*still in the history[\s\S]*torinao run work$/); assert.ok(!/hunter2|t-77|k-12/.test(said.join()));
  const file = await readFile(path, "utf8"); assert.ok(!file.includes("hunter2")); said.length = 0;
  await cleanFiles(root, config, "work", say); assert.deepEqual(said, [".torinao/work.json: nothing more to take out."]); assert.equal(await readFile(path, "utf8"), file);
  await assert.rejects(cleanFiles(root, config, "wrok", say), /no recording called "wrok"\. Did you mean "work"\?/);
  await assert.rejects(cleanFiles(root, parseConfig("url: https://app.test\nshots:\n  - name: home"), undefined, say), /nothing to clean/);
});
test("a demo from an older recording comes with a warning", async () => {
  await mkdir(join(root, ".torinao"), { recursive: true }); await mkdir(join(root, "dist"), { recursive: true }); await writeFile(join(root, "dist/index.html"), "<!doctype html><h1>Hi</h1>");
  const config = parseConfig("url: https://app.test\nshots:\n  - name: work\n    answers: .torinao/work.json\n    steps: [{ click: Go }]\n"), warned = async () => { const said = []; await makeDemo(root, config, "work", { out: "demo-site", say: text => said.push(text) }); return said.find(text => text.includes("WARNING")); };
  await writeFile(join(root, ".torinao/work.json"), JSON.stringify(old())); assert.match(await warned(), /GET \/api\/settings, GET \/api\/log, POST \/api\/search and 2 more places\. .*run torinao clean work/);
  await writeFile(join(root, ".torinao/work.json"), cleanAgain(old()).file); assert.equal(await warned(), undefined);
});
