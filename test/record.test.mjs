import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { Book } from "../dist/answers.js";
import { Cleaner, isCode, REMOVED } from "../dist/clean.js";
import { chromium } from "playwright";
import { parseConfig, variants } from "../dist/config.js";
import { makeDemo, serveDemo } from "../dist/demo.js";
import { recordShot } from "../dist/record-command.js";
import { run } from "../dist/run.js";
import { Session } from "../dist/session.js";
import { openStage } from "../dist/stage.js";
import { Window } from "../dist/window.js";
import { loginApp } from "./login-app.mjs";

// Made-up keys, in two parts, so that scanners do not take them for real ones.
const fake = (start, rest) => start + rest;

// What a person does in the window before pressing Enter.
const inWindow = use => async port => { const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); try { await use(browser.contexts()[0].pages()[0]); } finally { await browser.close(); } };

// A folder and an app of their own for each test, so one that fails does not take the others with it.
const made = [];
async function project() {
  const root = await mkdtemp(join(tmpdir(), "torinao-")), app = await loginApp(), path = join(root, "shots.yml");
  made.push({ root, app });
  await writeFile(path, `# my pictures\nurl: ${app.url}\nviewport: 900x600\nshots:\n  - name: home # keep this\n    page: /app\n`);
  return { root, app, path };
}
after(async () => { for (const { root, app } of made) { app.close(); await rm(root, { recursive: true, force: true }); } });
// Folders the recording window keeps its login in. None may be left behind. Other tests have their own at the same time.
const profiles = async () => (await readdir(tmpdir())).filter(name => name.startsWith(`torinao-window-${process.pid}-`)).sort();

// Recording takes a while, so the tests that need one share it. When it fails, each of them says so.
let recording; const recorded = () => recording ??= record().catch(error => { throw new Error(`The recording this test needs could not be made: ${error.message}`, { cause: error }); });
async function record() {
  const { root, app, path } = await project(), said = [];
  await recordShot(root, path, "workspace", { say: text => said.push(text), person: { signIn: inWindow(async page => {
    await page.getByLabel("Email").fill("ada@lovelace.org"); await page.getByLabel("Password").pressSequentially("hunter2-secret"); await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByText("engines.pdf").waitFor();
  }), use: async session => {
    const { page } = session; await page.getByText("engines.pdf").waitFor();
    await page.getByRole("link").click();
    await page.getByLabel("Due").focus(); await page.keyboard.type("01012025"); // January 1 works with either day-first or month-first input.
    await page.getByLabel("Mode").focus(); await page.keyboard.press("c"); // On a Mac the arrow keys only open the list, so the first letter picks it.
    await page.getByPlaceholder("Ask a question").click(); await page.keyboard.type("What is an engine?"); await page.getByRole("button", { name: "Ask", exact: true }).click();
    await page.getByText("Status: done").waitFor();
    await page.getByRole("button", { name: "Delete" }).nth(1).click();
    await page.locator("summary").click(); await page.getByText("Compared").waitFor();
    await page.waitForTimeout(300);
    const [x, y] = await page.evaluate(() => { const box = document.documentElement.lastElementChild.getBoundingClientRect(); return [box.right - 40, box.top + box.height / 2]; });
    await page.mouse.click(x, y); await session.finished;
  } } });
  return { root, app, path, said };
}

test("someone signs in and uses the app, and only the part after Start is kept", async () => {
  const before = await profiles(), { root, path, said } = await recorded();
  assert.deepEqual(await profiles(), before, "the window's folder, with the login in it, is gone");
  const yml = await readFile(path, "utf8"), shot = parseConfig(yml).shots[1];
  assert.ok(!yml.includes("lovelace")); assert.match(yml, /^# my pictures\n[\s\S]*- name: home # keep this/);
  assert.deepEqual(shot.steps, [
    { kind: "click", target: "person1@example.com" }, { kind: "type", target: "Due", text: "2025-01-01" }, { kind: "choose", target: "Mode", option: "Careful" }, { kind: "type", target: "Ask a question", text: "What is an engine?" }, { kind: "click", target: "Ask" }, { kind: "click", target: "css=body > main > button:nth-of-type(4)" }, { kind: "click", target: "Compare (all) 1/3 run" },
  ]);
  const file = await readFile(join(root, ".torinao/workspace.json"), "utf8");
  for (const secret of ["hunter2", "REALSIGNATURE", "refresh-me-forever", "lovelace.org", "/login"]) assert.ok(!file.includes(secret), secret);
  assert.ok(!file.includes(Buffer.from("ada@lovelace").toString("base64url").slice(2, 12)));
  assert.equal(JSON.parse(file).local[0].name, "session"); assert.match(file, /CS101/); assert.match(file, /engines\.pdf/);
  assert.ok(said.some(text => /Look through that file/.test(text)));
});
test("the same recording makes a live demo of the app, for people without an account", async () => {
  const { root, app, path } = await recorded(), calls = app.calls.length;
  await mkdir(join(root, "dist"), { recursive: true }); await writeFile(join(root, "dist/index.html"), await (await fetch(app.url + "/app")).text());
  const { folder, base } = await makeDemo(root, parseConfig(await readFile(path, "utf8")), "workspace", { out: "demo-site", say: () => {} }), demo = await serveDemo(folder, base), browser = await chromium.launch();
  try {
    const page = await browser.newPage(); await page.goto(demo.url);
    await page.getByText("Signed in as person1@example.com").waitFor(); await page.getByText("engines.pdf CS101 ready").waitFor();
    await page.getByLabel("Mode").selectOption("Careful"); await page.getByPlaceholder("Ask a question").fill("What is steam?"); await page.getByRole("button", { name: "Ask", exact: true }).click();
    await page.getByText("Try: “What is an engine? (Careful)”").waitFor();
    await page.getByPlaceholder("Ask a question").fill("What is an engine?"); await page.getByRole("button", { name: "Ask", exact: true }).click();
    await page.getByText("You asked: What is an engine? (Careful) Answer: 42").waitFor(); await page.getByText("Status: done").waitFor();
  } finally { await browser.close(); demo.close(); }
  assert.equal(app.calls.length, calls, "the real server was not asked");
});
test("it is filmed again without the server or the login, and stays the same", async () => {
  const { root, app, path } = await recorded();
  app.stopApi(); const before = app.calls.length;
  const config = parseConfig(await readFile(path, "utf8")); config.shots = [config.shots[1]];
  const [first] = await run(config, root); assert.deepEqual(first.unanswered, []); assert.ok(first.steady);
  const [again] = await run(config, root); assert.deepEqual([again.changed, again.share], [false, 0]);
  assert.equal(app.calls.length, before);
  const browser = await chromium.launch({ channel: process.env.TORINAO_CHANNEL || undefined });
  try {
    const stage = await openStage(browser, config, config.shots[0], variants(config.shots[0])[0], root), { page } = stage;
    assert.equal(await page.textContent("#me"), "Signed in as person1@example.com");
    await page.selectOption("#mode", "Careful"); await page.fill("#q", "What is an engine?"); await page.click("#ask"); await stage.settle(1000, 3);
    assert.match(await page.textContent("#a"), /What is an engine\? \(Careful\) Answer: 42/); assert.equal(await page.textContent("#st"), "Status: done");
    await page.evaluate(api => fetch(`${api}/new-thing`).catch(() => {}), app.api); assert.deepEqual(stage.unanswered(), [`GET ${app.api}/new-thing`]);
  } finally { await browser.close(); }
});
test("a window closed too early, or a name already used, leaves everything as it was", async () => {
  const { root, path } = await project(), before = await profiles(), source = await readFile(path, "utf8"), say = () => {};
  await assert.rejects(recordShot(root, path, "early", { say, person: { signIn: inWindow(page => page.goto("about:blank")), use: async () => {} } }), /window was closed first/);
  await assert.rejects(recordShot(root, path, "idle", { say, person: { signIn: async () => {}, use: async session => { await session.page.close(); } } }), /nothing was clicked/);
  await assert.rejects(recordShot(root, path, "home", { say }), /already has a shot/);
  await assert.rejects(recordShot(root, path, "../x", { say }), /letters, numbers/);
  assert.equal(await readFile(path, "utf8"), source); assert.ok(!existsSync(join(root, ".torinao/early.json")));
  assert.deepEqual(await profiles(), before);
});
test("a browser that does not start says why at once, and leaves nothing behind", { skip: process.platform === "win32" }, async () => {
  const { root } = await project(), before = await profiles(), program = join(root, "browser");
  const open = async script => {
    await writeFile(program, `#!/bin/sh\necho $$ > "${root}/pid"\n${script}\n`, { mode: 0o755 });
    const started = Date.now(), error = await Window.open("http://localhost:1/private?token=hunter2", { width: 800, height: 600 }, true, program).then(() => assert.fail("it opened"), error => error);
    assert.ok(Date.now() - started < 10_000, "it did not wait for a browser that had ended");
    assert.ok(!/hunter2|private|torinao-window-/.test(error.message), error.message);
    const pid = Number(await readFile(join(root, "pid"), "utf8")); assert.throws(() => process.kill(pid, 0), "the browser is gone");
    return error.message;
  };
  // Chromium prints its own address and folder when it has no sandbox, and then ends itself with a signal.
  assert.match(await open('echo "FATAL: No usable sandbox! $*" >&2; kill -TRAP $$'), /sandbox unavailable\. Install Google Chrome/);
  assert.match(await open("kill -TRAP $$"), /SIGTRAP/); assert.match(await open('echo "$*" >&2; exit 7'), /exit 7/);
  await assert.rejects(Window.open("http://localhost:1", { width: 800, height: 600 }, true, join(root, "none")), /ENOENT/);
  assert.deepEqual(await profiles(), before);
});
test("secrets are removed, and ordinary words are not", () => {
  const cleaner = new Cleaner(), jwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from('{"email":"me@corp.io","role":"admin"}').toString("base64url")}.abc-DEF_123`;
  const out = cleaner.value({ access_token: jwt, apiKey: "k", password: "p", total_tokens: "12", tokenizer: "gpt", state: "ready", code: "MATH1", bio: `mail me@corp.io or you@corp.io key ${fake("sk-", "proj-abcdefghijklmnopqrst")}`, nested: JSON.stringify({ refresh_token: "r" }), n: 5, no: null });
  assert.deepEqual([out.apiKey, out.password, out.total_tokens, out.tokenizer, out.state, out.code, out.n, out.no], [REMOVED, REMOVED, "12", "gpt", "ready", "MATH1", 5, null]);
  assert.deepEqual(JSON.parse(Buffer.from(out.access_token.split(".")[1], "base64url")), { email: "person1@example.com", role: "admin" }); assert.ok(out.access_token.endsWith(`.${REMOVED}`));
  assert.equal(out.bio, `mail person1@example.com or person2@example.com key ${REMOVED}`); assert.equal(JSON.parse(out.nested).refresh_token, REMOVED);
  assert.equal(cleaner.url("https://u:p@a.io/x?token=1&page=2&X-Amz-Signature=q&to=me@corp.io#k=v"), `https://a.io/x?token=${REMOVED}&page=2&X-Amz-Signature=${REMOVED}&to=person1%40example.com`);
  // Logins as Supabase and others keep them: JSON in text, in base64, in % codes, and under a name like a secret.
  const login = JSON.stringify({ access_token: jwt, refresh_token: "v7mpq2", opaque: "a8f7s6d5f4g3h2j1k0", user: { email: "me@corp.io", name: "Ada Lovelace", id: "8c5b1a3e-1111-4222-8333-444455556666" } });
  for (const [wrap, open] of [[t => t, t => t], [t => `base64-${Buffer.from(t).toString("base64url")}`, t => Buffer.from(t.slice(7), "base64url").toString()], [t => encodeURIComponent(t), t => decodeURIComponent(t)]]) {
    const clean = cleaner.value(wrap(login), "sb-x-auth-token"), inside = JSON.parse(open(clean));
    assert.deepEqual([inside.refresh_token, inside.opaque, inside.user], [REMOVED, REMOVED, { email: "person1@example.com", name: "Ada Lovelace", id: "8c5b1a3e-1111-4222-8333-444455556666" }]); assert.equal(cleaner.value(clean, "sb-x-auth-token"), clean);
  }
  cleaner.secret("cookie-only-the-server-reads"); assert.equal(cleaner.sweep('{"x":"cookie-only-the-server-reads","y":"a8f7s6d5f4g3h2j1k0"}'), `{"x":"${REMOVED}","y":"${REMOVED}"}`);
  const twice = cleaner.json(JSON.stringify(out)); assert.equal(twice, JSON.stringify(out));
});
test("secrets are found when their name stands next to them", () => {
  const cleaner = new Cleaner(), pem = kind => `-----BEGIN ${kind}-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC/x\nMzEfYyjiWA4R4\n-----END ${kind}-----`;
  const out = cleaner.value({
    settings: [{ key: "password", value: "hunter2" }, { name: "SMTP_PASSWORD", value: "p w" }, { name: "theme", value: "dark" }, { name: "Reset password", label: "Reset" }],
    headers: [["x-api-key", "k-12"], ["accept", "text/html"]], tags: ["password", "token"],
    recoveryCodes: ["abcd-1234", "efgh-5678"], mnemonic: "legal winner thank year", country_code: "US",
    db: "postgres://app:hunter22@db.example.net:5432/main", cache: "REDIS_URL=redis://:pw12@cache:6379", port: "http://localhost:3000/a@b",
    text: `before ${pem("RSA PRIVATE KEY")} after`, open: pem("PUBLIC KEY").replace(/\n[^-]+\n/, " x "),
  });
  assert.deepEqual(out.settings, [{ key: "password", value: REMOVED }, { name: "SMTP_PASSWORD", value: REMOVED }, { name: "theme", value: "dark" }, { name: "Reset password", label: "Reset" }]);
  assert.deepEqual([out.headers, out.tags], [[["x-api-key", REMOVED], ["accept", "text/html"]], ["password", "token"]]);
  assert.deepEqual([out.recoveryCodes, out.mnemonic, out.country_code], [[REMOVED, REMOVED], REMOVED, "US"]);
  assert.deepEqual([out.db, out.cache, out.port], [`postgres://app:${REMOVED}@db.example.net:5432/main`, `REDIS_URL=redis://:${REMOVED}@cache:6379`, "http://localhost:3000/a@b"]);
  assert.equal(out.text, `before -----BEGIN RSA PRIVATE KEY----- ${REMOVED} -----END RSA PRIVATE KEY----- after`); assert.equal(out.open, "-----BEGIN PUBLIC KEY----- x -----END PUBLIC KEY-----");
  for (const key of [fake("npm_", "a1".repeat(18)), fake("hf_", "aB".repeat(17)), fake("whsec_", "aB3".repeat(8)), fake("shpat_", "0a".repeat(16)), fake("ASIA", "ABCDEFGHIJKLMNOP")]) assert.equal(cleaner.text(`key ${key}.`), `key ${REMOVED}.`);
  assert.deepEqual(new Cleaner().value(out), out);
});
test("a name in a pair counts when people would read it as the name of a secret", () => {
  const cleaner = new Cleaner();
  assert.deepEqual(cleaner.value([{ name: "API key", value: "k1" }, { name: "Access Token", value: "t1" }, { name: "Secret garden", value: 25 }, { key: "otp", value: 493021 }]), [{ name: "API key", value: REMOVED }, { name: "Access Token", value: REMOVED }, { name: "Secret garden", value: 25 }, { key: "otp", value: REMOVED }]);
  assert.deepEqual(cleaner.value([["Secret garden", 25], ["Tea house", 4]]), [["Secret garden", 25], ["Tea house", 4]]);
  // On a live connection, a list with one sign-in in it looks like a list of pairs.
  assert.deepEqual(JSON.parse(cleaner.message('[["login","hunter2"]]')), [["login", REMOVED]]);
});
test("labels about passwords are kept, and passwords are not", () => {
  const labels = { forgotPassword: "Forgot your password?", "login.reset_password": "Reset password", signInWithToken: "Sign in with a token", enterApiKey: "Enter your API key" };
  assert.deepEqual(new Cleaner().value(labels), labels);
  for (const [key, value] of [["password", "my password"], ["token", "a token"], ["userPassword", "correct horse battery"], ["userPassword", "my password is hunter2"], ["newPassword", "password"], ["dbPassword", "MyPassword"], ["newPassword", "my new password"], ["clientSecret", "secret sauce recipe"], ["clientSecret", "abc def"], ["accessToken", "token $ecret"]]) assert.equal(new Cleaner().value({ [key]: value })[key], REMOVED, `${key}: ${value}`);
});
test("numeric secrets and values containing the redaction marker are still removed", () => {
  const cleaner = new Cleaner();
  const result = cleaner.value({ otp: 123456, cvv: 123, total: 123456, password: REMOVED + "-sample" });
  assert.deepEqual(result, { otp: REMOVED, cvv: REMOVED, total: 123456, password: REMOVED });
  assert.deepEqual(cleaner.value(result), result);
});
test("form bodies and embedded authorization headers lose their credentials", () => {
  const cleaner = new Cleaner();
  assert.equal(cleaner.json("password=mockOnly&name=demo"), "password=" + REMOVED + "&name=demo");
  assert.equal(cleaner.json("name=demo&pass%77ord=other+example"), "name=demo&pass%77ord=" + REMOVED);
  for (const scheme of ["Bearer", "Basic"]) {
    const prefix = "Authorization: " + scheme + " ";
    const result = cleaner.text(prefix + "invented.demo.value\nAccept: text/plain");
    assert.equal(result, prefix + REMOVED + "\nAccept: text/plain");
    assert.equal(cleaner.text(result), result);
  }
});
test("codes are found by how they look, and get the same stand-in everywhere", () => {
  const cleaner = new Cleaner(), id = "x7Kp2mQ9vT4sLw8RbN3z", out = cleaner.value({ bearer: "abc-def", csrf: "short1", passwordHash: "h", id, link: `https://app.test/items/${id}?token=t1&page=2`, key: "q9w8e7r6t5y4u3i2o1p0", hook: `https://hooks.slack.com/services/T0/B0/${id}`, file: "https://s3.test/a.pdf?X-Amz-Signature=5f6e" });
  assert.deepEqual([out.bearer, out.csrf, out.passwordHash], [REMOVED, REMOVED, REMOVED]); assert.match(out.id, /^torinao-[a-z]{10}$/);
  assert.deepEqual([out.link, out.hook], [`https://app.test/items/${out.id}?token=${REMOVED}&page=2`, `https://hooks.slack.com/services/T0/B0/${out.id}`]); assert.equal(out.file, `https://s3.test/a.pdf?X-Amz-Signature=${REMOVED}`); assert.match(out.key, /^torinao-/);
  assert.equal(new Cleaner().url(`https://app.test/items/${id}`), `https://app.test/items/${out.id}`); assert.equal(cleaner.json(JSON.stringify(out)), JSON.stringify(out));
  const firebaseKey = "AIzaSy" + randomBytes(25).toString("base64url").slice(0, 33);
  for (const plain of ["gpt-4o-mini-2024-07-18", "claude-3-5-sonnet-20241022", "introductionToComputerScience101", "home-page-variant-2024", "2024-12-27T10:00:00.000Z", "8c5b1a3e-1111-4222-8333-444455556666", "1234567890123456", "internationalisation", "/assets/index-a1B2c3D4e5F6g7H8.js", "M10 5c0-4-3-7-7-7h-8v16h8c4 0 7-3 7-7", `firebase:authUser:${firebaseKey}:[DEFAULT]`, `data:image/png;base64,${"iVBORw0KGgoAAAANSUhEUg1".repeat(12)}`, "iVBORw0KGgoAAAANSUhEUg1/+".repeat(12), "user_profile_settings_page_v2", "isIPv4MappedAddress", "startSegmentHTML2", "getPayloadLength64", "isInHookUserCodeInDev", "sort=updated_at&page=12"]) assert.equal(cleaner.value(plain), plain);
});
test("words used to filter or sort are kept, and an answer can still be read", () => {
  const cleaner = new Cleaner(), save = (url, body) => ({ method: "GET", url: cleaner.request(url), status: 200, type: "", body: cleaner.json(body) });
  const saved = [save("https://app.test/tasks?state=in_progress", '[{"state":"in_progress"}]'), save("https://app.test/tasks?state=open", '[{"state":"open"}]'), save("https://app.test/tasks?key=description", '[{"description":"Chair"}]'), save("https://app.test/login", '{"session_id":1735300000,"at":1735300000,"big":17353000001}')];
  const { answers } = JSON.parse(cleaner.sweep(JSON.stringify({ answers: saved }))), book = new Book(answers), next = new Cleaner();
  for (const [query, body] of [["state=open", '[{"state":"open"}]'], ["state=in_progress", '[{"state":"in_progress"}]'], ["key=description", '[{"description":"Chair"}]']]) assert.equal(book.find("GET", next.request(`https://app.test/tasks?${query}`)).body, body);
  assert.deepEqual(JSON.parse(answers[3].body), { session_id: REMOVED, at: 1111111111, big: 17353000001 });
  assert.equal(cleaner.url("https://app.test/back?code=4x9Tq&state=k2J9x"), `https://app.test/back?code=${REMOVED}&state=${REMOVED}`);
  for (const plain of ["20241227T100000Z", "M3-3V5a2-2H5V3h14v14z"]) assert.equal(cleaner.value(plain), plain);
});
test("an address the app builds from a replaced id or email still finds its answer", () => {
  const cleaner = new Cleaner(), id = "x7Kp2mQ9vT4sLw8RbN3z", list = JSON.parse(cleaner.json(JSON.stringify([{ id, email: "ada+x@corp.io" }])))[0];
  const book = new Book([`items/${id}.json`, `faces/${id}.png`, "people/ada%2Bx%40corp.io"].map(path => ({ method: "GET", url: cleaner.request(`https://app.test/${path}`), status: 200, type: "", body: path }))), next = new Cleaner();
  assert.ok(!JSON.stringify(list).includes(id));
  for (const [path, body] of [[`items/${list.id}.json`, `items/${id}.json`], [`faces/${list.id}.png`, `faces/${id}.png`], [`people/${encodeURIComponent(list.email)}`, "people/ada%2Bx%40corp.io"]]) assert.equal(book.find("GET", next.request(`https://app.test/${path}`))?.body, body);
});
test("a login packed in base64 is cleaned inside other text too", () => {
  const packed = Buffer.from('{"access_token":"open-sesame"}').toString("base64url");
  for (const out of [new Cleaner().text(`session ${packed} saved`), new Cleaner().request(`https://app.test/back?data=${packed}`)]) assert.deepEqual(JSON.parse(Buffer.from(/eyJ[\w-]+/.exec(out)[0], "base64url")), { access_token: REMOVED });
});
test("nearly every random key is recognised", () => {
  // The README says 1 in 25 of the shortest. About 45 of 2000 is usual, and chance moves that by a dozen or more.
  for (const make of [() => randomBytes(16).toString("hex"), () => randomBytes(32).toString("base64url"), () => randomBytes(15).toString("base64url").replace(/[-_]/g, "x"), () => randomBytes(16).toString("base64url")]) {
    const missed = Array.from({ length: 2000 }, make).filter(key => !isCode(key)); assert.ok(missed.length < 80, `${missed.length} of 2000, such as ${missed[0]}`);
  }
});
test("the same question gets its own answer, and asking again gets the next one", () => {
  const answer = (body, extra = {}) => ({ method: "GET", url: "http://a/s", status: 200, type: "", body, ...extra });
  const book = new Book([answer("1"), answer("2"), answer("p2", { url: "http://a/list?page=2" }), answer("p1", { url: "http://a/list?page=1" }), answer("A", { method: "POST", ask: '{"operationName":"A"}' }), answer("B", { method: "POST", ask: '{"operationName":"B"}' })]);
  assert.deepEqual(["1", "2", "2"], [0, 0, 0].map(() => book.find("GET", "http://other/s").body));
  assert.equal(book.find("GET", "http://a/list?page=1").body, "p1"); assert.equal(book.find("GET", "http://a/list?page=9").body, "p2");
  assert.equal(book.find("POST", "http://a/s", '{"operationName":"B","t":1}').body, "B"); assert.equal(book.find("GET", "http://a/none"), null);
});

test("recording a filter clear keeps the empty type step and intentional whitespace", async () => {
  let hear;
  const context = {
    exposeBinding: async (_name, binding) => { hear = message => binding(null, message); },
    addInitScript: async () => {}, on: () => {},
    storageState: async () => ({ cookies: [], origins: [] }),
    newCDPSession: async () => ({ on: () => {}, send: async () => {} }),
  };
  const page = { context: () => context, url: () => "http://localhost:3000/", on: () => {}, once: () => {}, reload: async () => {}, evaluate: async () => [] };
  const session = await Session.open(page); await session.start();
  await hear({ kind: "type", target: "Search", text: "Ada" });
  await hear({ kind: "type", target: "Search", text: "" });
  await hear({ kind: "click", target: "Apply" });
  await hear({ kind: "type", target: "Search", text: " Bob " });
  session.stop();
  assert.deepEqual(session.steps(), [
    { kind: "type", target: "Search", text: "" },
    { kind: "click", target: "Apply" },
    { kind: "type", target: "Search", text: " Bob " },
  ]);
});
