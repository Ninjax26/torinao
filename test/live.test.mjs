import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import * as engines from "playwright";
import { Cleaner } from "../dist/clean.js";
import { parseConfig } from "../dist/config.js";
import { makeDemo, serveDemo } from "../dist/demo.js";
import { fillIn } from "../dist/login.js";
import { makeMp4 } from "../dist/mp4.js";
import { recordShot } from "../dist/record-command.js";
import { run } from "../dist/run.js";
import { liveApp } from "./live-app.mjs";

const root = await mkdtemp(join(tmpdir(), "torinao-live-")), app = await liveApp(), said = [];
const LOGIN = (password = "$LIVE_TEST_PASSWORD") => `login:\n  page: /login\n  steps:\n    - type: { into: Name, text: Ada }\n    - type: { into: Password, text: ${password} }\n    - click: Sign in\n    - wait: Hello Ada, ready\n`;
process.env.LIVE_TEST_PASSWORD = "open-sesame";
let browser, source, saved;
before(async () => {
  browser = await engines[process.env.TORINAO_DEMO_BROWSER ?? "chromium"].launch();
  await writeFile(join(root, "shots.yml"), `url: ${app.url}\n${LOGIN()}shots:\n  - name: home\n`);
  await recordShot(root, join(root, "shots.yml"), "chat", { say: text => said.push(text), person: {
    signIn: async port => { const window = await engines.chromium.connectOverCDP(`http://127.0.0.1:${port}`), page = window.contexts()[0].pages()[0]; await page.getByLabel("Password").fill("open-sesame"); await page.getByRole("button").click(); await page.getByText("Hello Ada").waitFor(); await window.close(); },
    use: async session => { const { page } = session; await page.getByText("Welcome").waitFor(); await page.getByPlaceholder("Message").click(); await page.keyboard.type("What is it?"); await page.getByRole("button", { name: "Send" }).click(); await page.getByText("It is 42").waitFor(); await page.getByRole("button", { name: "Like" }).click(); await page.getByText("Liked by").waitFor(); await page.waitForTimeout(200); session.stop(); },
  } });
  source = await readFile(join(root, "shots.yml"), "utf8"); saved = JSON.parse(await readFile(join(root, ".torinao/chat.json"), "utf8"));
});
after(async () => { await browser?.close(); app.close(); await rm(root, { recursive: true, force: true }); });

test("a live connection is recorded, without what could open an account", () => {
  assert.deepEqual(saved.sockets.map(({ messages }) => messages.map(({ from }) => from).join()), ["app,server,app,server,server,server,server"]);
  const text = JSON.stringify(saved); for (const secret of [...app.secrets, "lovelace", "open-sesame"]) assert.ok(!text.includes(secret), secret);
  assert.equal(saved.sockets[0].messages.at(-1).after, 0, "the like follows from the request"); assert.ok(said.some(line => /7 messages of 1 live connection/.test(line)));
  assert.equal(new Cleaner().message('42/room,["auth",{"token":"abc","mail":"ada@lovelace.org"}]'), '42/room,["auth",{"token":"removed-by-torinao","mail":"person1@example.com"}]');
});
test("a page behind a server login is filmed with the live messages, and stays the same", async () => {
  assert.match(source, /login: true/); const config = parseConfig(source); config.shots = config.shots.filter(({ name }) => name === "chat"); assert.equal(config.shots[0].login, true);
  config.shots[0].steps.push({ kind: "wait", for: "Hello Ada, ready" }); // The dev server's own connection is a real one.
  const before = app.calls.length, [first] = await run(config, root); assert.deepEqual(first.unanswered, []);
  // Signing in opens the real page once. After that the film gets only its pages from the server.
  assert.equal(app.calls.slice(before).filter(call => /WS|like/.test(call)).length, 1); assert.ok(app.calls.slice(before).includes("GET /"));
  const [again] = await run(config, root); assert.deepEqual([again.changed, again.share], [false, 0]);
});
test("pictures use the login too, and a wrong password is explained without showing it", async () => {
  const [home] = await run({ ...parseConfig(source), shots: parseConfig(source).shots.slice(0, 1) }, root); assert.ok(home.steady);
  const wrong = parseConfig(source.replace("$LIVE_TEST_PASSWORD", "not-the-password")); wrong.shots.length = 1; wrong.login.steps.pop();
  await assert.rejects(run(wrong, root), /still asks for a password/);
  const lost = parseConfig(source.replace("into: Password", "into: Secret word").replace("$LIVE_TEST_PASSWORD", "not-the-password")); lost.shots.length = 1;
  await assert.rejects(run(lost, root), error => /Signing in, step 2 \(type: Secret word\): could not find "Secret word"/.test(error.message) && !error.message.includes("not-the-password"));
});
test("passwords come from outside shots.yml", () => {
  const steps = parseConfig(source).login.steps;
  assert.equal(fillIn(steps, { LIVE_TEST_PASSWORD: "x" })[1].text, "x"); assert.throws(() => fillIn(steps, {}), /needs LIVE_TEST_PASSWORD\. Here: put LIVE_TEST_PASSWORD=\.\.\. in front/);
  assert.throws(() => parseConfig("url: http://x\nshots:\n  - name: a\n    login: true"), /login needs steps/); assert.throws(() => parseConfig("url: http://x\nlogin: { steps: [{ hover: a }] }\nshots:\n  - name: a"), /hover is not needed/);
  const mixed = parseConfig(`url: http://x\n${LOGIN()}shots:\n  - name: a\n  - name: b\n    answers: x.json\n  - name: c\n    login: false`); assert.deepEqual(mixed.shots.map(({ login }) => login), [true, false, false]);
});
test("a finished film becomes an MP4", async () => {
  await makeMp4(parseConfig(source), root, "chat", text => said.push(text));
  const file = await readFile(join(root, "chat.mp4")); assert.equal(file.subarray(4, 8).toString(), "ftyp"); assert.ok(file.includes("avcC") && file.length > 20_000, `${file.length} bytes`); assert.match(said.at(-1), /chat\.mp4: \d+\.\d seconds, 960x600/);
  await assert.rejects(makeMp4(parseConfig(source), root, "home", () => {}), /a picture and not a film/);
});

// A demo made by hand from messages in the ways that common libraries write them.
async function demo(recording, use) {
  const folder = await mkdtemp(join(tmpdir(), "torinao-live-demo-"));
  try {
    await mkdir(join(folder, "dist")); await mkdir(join(folder, ".torinao")); await writeFile(join(folder, "dist/index.html"), "<!doctype html><head></head><body><button>Go</button>");
    await writeFile(join(folder, ".torinao/a.json"), JSON.stringify({ about: "", date: "2026-01-02T10:00:00Z", answers: [], ...recording }));
    const made = await makeDemo(folder, parseConfig("url: http://x\nshots:\n  - name: a\n    answers: .torinao/a.json"), "a", { out: "demo-site", say: () => {} }), site = await serveDemo(made.folder, made.base), context = await browser.newContext(), page = await context.newPage();
    try { await page.goto(site.url); return await use(page, site.url); } finally { await context.close(); site.close(); }
  } finally { await rm(folder, { recursive: true, force: true }); }
}
const fromApp = text => ({ from: "app", text: typeof text === "string" ? text : JSON.stringify(text) }), server = (text, more = {}) => ({ from: "server", text: typeof text === "string" ? text : JSON.stringify(text), ms: 5, ...more });
// Sends a list of messages and returns everything that is heard within a moment.
const talk = (page, address, sends, ms = 500) => page.evaluate(([address, sends, ms]) => new Promise(done => { const heard = [], socket = new WebSocket(address); socket.onopen = () => sends.forEach(text => socket.send(text)); socket.onmessage = event => heard.push(event.data); socket.onclose = () => heard.push("closed"); setTimeout(() => done(heard), ms); }), [address, sends.map(text => typeof text === "string" ? text : JSON.stringify(text)), ms]);

test("in a demo, answers over a live connection belong to the question that was asked", () => demo({ sockets: [{ url: "wss://api.test/live", messages: [server({ hello: 1 }), fromApp({ id: 1, sub: "news" }), server({ id: 1, data: "news" }), fromApp({ id: 2, sub: "sport" }), server({ id: 2, data: "sport" }), fromApp({ type: "ping", ref: 3 }), server({ type: "pong", ref: 3 })] }] }, async page => {
  const parse = list => list.map(text => JSON.parse(text)), at = "wss://api.test/live";
  assert.deepEqual(parse(await talk(page, at, [{ id: 71, sub: "news" }])), [{ hello: 1 }, { id: 71, data: "news" }]);
  assert.deepEqual(parse(await talk(page, at, [{ id: 8, sub: "sport" }, { id: 9, sub: "news" }])).map(({ id, data }) => [id, data]).sort(), [[8, "sport"], [9, "news"], [undefined, undefined]].sort());
  assert.deepEqual(parse(await talk(page, at, [{ id: 1, sub: "weather" }])), [{ hello: 1 }]);
  assert.ok(parse(await talk(page, at, [{ type: "ping", ref: 40 }])).some(({ type, ref }) => type === "pong" && ref === 40));
}));
test("Socket.IO keeps its connection, and its answers find their question", () => demo({ sockets: [{ url: "ws://x/socket.io/?EIO=4", messages: [server('0{"sid":"a","pingInterval":25000,"pingTimeout":20000}'), fromApp("40"), server('40{"sid":"b"}'), fromApp('420["ask",{"text":"hi"}]'), server('430["hello"]'), server("2"), fromApp("3")] }] }, async page => {
  const heard = await talk(page, "ws://localhost:1/socket.io/?EIO=4", ["40", '427["ask",{"text":"hi"}]']);
  assert.equal(JSON.parse(heard[0].slice(1)).pingInterval, 1e9); assert.deepEqual(heard.slice(1), ['40{"sid":"b"}', '437["hello"]']);
}));
test("a message that followed from a request waits for it, and a connection the server closed is closed", () => demo({ answers: [{ method: "POST", url: "https://api.test/like", status: 200, type: "application/json", body: "{}" }], sockets: [{ url: "wss://api.test/live", messages: [server("early"), server("liked", { after: 0 })], closed: true }] }, async page => {
  const heard = await page.evaluate(() => new Promise(done => { const heard = [], socket = new WebSocket("wss://api.test/live"); socket.onmessage = event => heard.push(event.data); socket.onclose = () => { heard.push("closed"); done(heard); }; setTimeout(() => { heard.push("asking"); fetch("https://api.test/like", { method: "POST" }); }, 400); }));
  assert.deepEqual(heard, ["early", "asking", "liked", "closed"]);
}));
test("a login in the browser's database is there in a demo, and the visitor's own database is not touched", () => demo({ databases: [{ name: "firebase", version: 3, stores: [{ name: "logins", autoIncrement: false, keyPath: "key", records: [{ value: { key: "user", name: "Ada" } }, { valueEncoded: ["o", "key", "when", "at", { d: "2026-01-01T00:00:00.000Z" }] }], indexes: [{ name: "by", keyPath: "name", multiEntry: false, unique: false }] }, { name: "loose", autoIncrement: true, records: [{ key: 5, value: "five" }], indexes: [] }] }] }, async (page, url) => {
  const all = () => page.evaluate(() => new Promise((done, fail) => { const request = indexedDB.open("firebase"); request.onerror = () => fail(request.error); request.onsuccess = () => { const db = request.result, t = db.transaction(["logins", "loose"], "readwrite"), logins = t.objectStore("logins"), out = [db.name, db.version, [...logins.indexNames].join()]; logins.getAll().onsuccess = event => out.push(event.target.result.map(({ key, name, at }) => name ?? at.toISOString())); t.objectStore("loose").get(5).onsuccess = event => out.push(event.target.result); logins.put({ key: "user", name: "Bob" }); t.oncomplete = () => { db.close(); done(out); }; }; }));
  assert.deepEqual(await all(), ["firebase", 3, "by", ["Ada", "2026-01-01T00:00:00.000Z"], "five"]);
  await page.reload(); assert.deepEqual((await all())[3], ["Bob", "2026-01-01T00:00:00.000Z"]);
  assert.deepEqual(await page.evaluate(() => indexedDB.databases().then(list => list.map(({ name }) => name))), ["firebase"]);
  // Another page of the same address sees no database called firebase.
  await page.route("**/mine", route => route.fulfill({ contentType: "text/html", body: "mine" })); await page.goto(new URL("mine", url).href);
  assert.ok((await page.evaluate(() => indexedDB.databases())).every(({ name }) => name !== "firebase"));
}));
test("a name in the browser's database that says secret is enough to take it out", () => {
  assert.deepEqual(new Cleaner().value(["o", "refreshToken", "short", "name", "Ada", "inner", ["o", "apiKey", "k1"]]), ["o", "refreshToken", "removed-by-torinao", "name", "Ada", "inner", ["o", "apiKey", "removed-by-torinao"]]);
});
test("secrets are found in the ways that live connections and streamed answers write them", () => {
  const pass = "hunter2-Pw!9", key = "tok_" + "9f3a", gone = (text, how = "message") => { const out = new Cleaner()[how](text); assert.ok(!out.includes(pass) && !out.includes(key), out); return out; };
  for (const text of [
    `42["login","ada","${pass}"]`, `40/admin,{"token":"${key}"}`, `a${JSON.stringify([JSON.stringify({ token: key })])}`, `CONNECT\nlogin:ada\npasscode:${pass}\n\n\0`, JSON.stringify([`CONNECT\npasscode:${pass}\n\n\0`]), `PASS ${pass}`,
    `{"protocol":"json"}\u001e{"type":1,"target":"Login","arguments":["ada","${pass}"]}\u001e`, `{"method":"account.login","params":["ada","${pass}"]}`, `["1","2","room","phx_join",{"access_token":"${key}"}]`,
  ]) gone(text);
  assert.equal(gone(`event: x\r\ndata: {"token":"${key}","n":1}\r\n\r\ndata: [DONE]\n\n`, "json"), 'event: x\r\ndata: {"token":"removed-by-torinao","n":1}\r\n\r\ndata: [DONE]\n\n');
  gone(`{"type":"a"}\n{"accessKey":"${key}","pwd":"${pass}","auth":"${key}"}\n`, "json"); gone(`https://a.test/ws?ticket=${key}&auth=${key}`, "url");
  // Ordinary things that only look alike.
  const plain = '{"auth":true,"pin":1,"rule":{"auth":"required","pin":"top"},"author":"Ada","menu":["login","Settings"],"compass":"north"}'; assert.equal(new Cleaner().json(plain), plain);
});
test("data in a format of its own is only saved when nothing in it looks private", () => {
  const pack = (...parts) => Buffer.concat(parts.flatMap(part => [Buffer.from([0x82, 0xa5, 0xff, part.length]), Buffer.from(part)])), bytes = data => new Cleaner().bytes(data);
  const plain = pack("title", "Milk and bread"); assert.ok(plain.equals(bytes(plain)));
  for (const secret of ["ada@lovelace.org", "Zx81Lm29Qk47Vb63", "Bearer " + "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl"]) assert.equal(bytes(pack("who", secret)), null, secret);
  assert.equal(String(bytes(Buffer.from('{"token":"abc","n":1}'))), '{"token":"removed-by-torinao","n":1}');
  // What was seen as a secret elsewhere is known here too.
  const cleaner = new Cleaner(); cleaner.secret("plain words here"); assert.equal(cleaner.bytes(pack("x", "plain words here")), null);
});
test("a demo keeps apart everything a page can store, even when nothing was recorded there", () => demo({}, async (page, url) => {
  await page.route("**/mine", route => route.fulfill({ contentType: "text/html", body: "mine" })); const mine = new URL("mine", url).href;
  const look = () => page.evaluate(async () => {
    const db = await new Promise((done, fail) => { const request = indexedDB.open("notes", 1); request.onupgradeneeded = () => request.result.createObjectStore("all"); request.onsuccess = () => done(request.result); request.onerror = () => fail(request.error); });
    const all = db.transaction("all", "readwrite").objectStore("all"), was = await new Promise(done => { all.get("who").onsuccess = event => done(event.target.result ?? null); }); all.put(document.title, "who"); db.close();
    const cache = await caches.open("pages"), old = await (await caches.match("/kept"))?.text() ?? null; await cache.put("/kept", new Response(document.title));
    return [was, old, await caches.keys(), await caches.has("pages")];
  });
  await page.goto(mine); await page.evaluate(() => { document.title = "visitor"; }); assert.deepEqual(await look(), [null, null, ["pages"], true]);
  await page.goto(url); await page.evaluate(() => { document.title = "demo"; }); assert.deepEqual(await look(), [null, null, ["pages"], true]); assert.equal((await look())[0], "demo"); assert.equal(await page.evaluate(() => typeof window.cookieStore), "undefined");
  // The WebKit of Playwright forgets what is in a cache on the next page, with or without a demo.
  await page.goto(mine); const [database, cache] = await look(); assert.equal(database, "visitor"); if (process.env.TORINAO_DEMO_BROWSER !== "webkit") assert.equal(cache, "visitor");
}));
