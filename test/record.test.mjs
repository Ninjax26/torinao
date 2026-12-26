import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Book } from "../dist/answers.js";
import { Cleaner, REMOVED } from "../dist/clean.js";
import { chromium } from "playwright";
import { parseConfig, variants } from "../dist/config.js";
import { recordShot } from "../dist/record-command.js";
import { run } from "../dist/run.js";
import { openStage } from "../dist/stage.js";
import { loginApp } from "./login-app.mjs";

// What a person does in the window before pressing Enter.
const inWindow = use => async port => { const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); try { await use(browser.contexts()[0].pages()[0]); } finally { await browser.close(); } };

let root, app; const path = () => join(root, "shots.yml");
before(async () => { root = await mkdtemp(join(tmpdir(), "torinao-")); app = await loginApp(); await writeFile(path(), `# my pictures\nurl: ${app.url}\nviewport: 900x600\nshots:\n  - name: home # keep this\n    page: /app\n`); });
after(async () => { app.close(); await rm(root, { recursive: true, force: true }); });

test("someone signs in and uses the app, and only the part after Start is kept", async () => {
  const said = [];
  await recordShot(root, path(), "workspace", { say: text => said.push(text), person: { signIn: inWindow(async page => {
    await page.getByLabel("Email").fill("ada@lovelace.org"); await page.getByLabel("Password").pressSequentially("hunter2-secret"); await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByText("engines.pdf").waitFor();
  }), use: async session => {
    const { page } = session; await page.getByText("engines.pdf").waitFor();
    await page.getByRole("link").click();
    await page.getByLabel("Mode").focus(); await page.keyboard.press("c"); // On a Mac the arrow keys only open the list, so the first letter picks it.
    await page.getByPlaceholder("Ask a question").click(); await page.keyboard.type("What is an engine?"); await page.getByRole("button", { name: "Ask", exact: true }).click();
    await page.getByText("Status: done").waitFor();
    await page.getByRole("button", { name: "Delete" }).nth(1).click();
    await page.waitForTimeout(300);
    const [x, y] = await page.evaluate(() => { const box = document.documentElement.lastElementChild.getBoundingClientRect(); return [box.right - 40, box.top + box.height / 2]; });
    await page.mouse.click(x, y); await session.finished;
  } } });
  const yml = await readFile(path(), "utf8"), shot = parseConfig(yml).shots[1];
  assert.ok(!yml.includes("lovelace")); assert.match(yml, /^# my pictures\n[\s\S]*- name: home # keep this/);
  assert.deepEqual(shot.steps, [
    { kind: "click", target: "person1@example.com" }, { kind: "choose", target: "Mode", option: "Careful" }, { kind: "type", target: "Ask a question", text: "What is an engine?" }, { kind: "click", target: "Ask" }, { kind: "click", target: "css=body > main > button:nth-of-type(4)" },
  ]);
  const file = await readFile(join(root, ".torinao/workspace.json"), "utf8");
  for (const secret of ["hunter2", "REALSIGNATURE", "refresh-me-forever", "lovelace.org", "/login"]) assert.ok(!file.includes(secret), secret);
  assert.ok(!file.includes(Buffer.from("ada@lovelace").toString("base64url").slice(2, 12)));
  assert.equal(JSON.parse(file).local[0].name, "session"); assert.match(file, /CS101/); assert.match(file, /engines\.pdf/);
  assert.ok(said.some(text => /Look through that file/.test(text)));
});
test("it is filmed again without the server or the login, and stays the same", async () => {
  app.stopApi(); const before = app.calls.length;
  const config = parseConfig(await readFile(path(), "utf8")); config.shots = [config.shots[1]];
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
  const source = await readFile(path(), "utf8"), say = () => {};
  await assert.rejects(recordShot(root, path(), "early", { say, person: { signIn: inWindow(page => page.goto("about:blank")), use: async () => {} } }), /window was closed first/);
  await assert.rejects(recordShot(root, path(), "idle", { say, person: { signIn: async () => {}, use: async session => { await session.page.close(); } } }), /nothing was clicked/);
  await assert.rejects(recordShot(root, path(), "home", { say }), /already has a shot/);
  await assert.rejects(recordShot(root, path(), "../x", { say }), /letters, numbers/);
  assert.equal(await readFile(path(), "utf8"), source); assert.ok(!existsSync(join(root, ".torinao/early.json")));
});
test("secrets are removed, and ordinary words are not", () => {
  const cleaner = new Cleaner(), jwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from('{"email":"me@corp.io","role":"admin"}').toString("base64url")}.abc-DEF_123`;
  const out = cleaner.value({ access_token: jwt, apiKey: "k", password: "p", total_tokens: "12", tokenizer: "gpt", state: "ready", code: "MATH1", bio: `mail me@corp.io or you@corp.io key sk-proj-abcdefghijklmnopqrst`, nested: JSON.stringify({ refresh_token: "r" }), n: 5, no: null });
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
test("the same question gets its own answer, and asking again gets the next one", () => {
  const answer = (body, extra = {}) => ({ method: "GET", url: "http://a/s", status: 200, type: "", body, ...extra });
  const book = new Book([answer("1"), answer("2"), answer("p2", { url: "http://a/list?page=2" }), answer("p1", { url: "http://a/list?page=1" }), answer("A", { method: "POST", ask: '{"operationName":"A"}' }), answer("B", { method: "POST", ask: '{"operationName":"B"}' })]);
  assert.deepEqual(["1", "2", "2"], [0, 0, 0].map(() => book.find("GET", "http://other/s").body));
  assert.equal(book.find("GET", "http://a/list?page=1").body, "p1"); assert.equal(book.find("GET", "http://a/list?page=9").body, "p2");
  assert.equal(book.find("POST", "http://a/s", '{"operationName":"B","t":1}').body, "B"); assert.equal(book.find("GET", "http://a/none"), null);
});
