import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import * as engines from "playwright";
import { parseConfig } from "../dist/config.js";
import { baseOf, findBuild, makeDemo, serveDemo } from "../dist/demo.js";

const API = "https://api.shop.test", json = body => ({ status: 200, type: "application/json", body: JSON.stringify(body) });
const answers = [
  { method: "GET", url: `${API}/items`, ...json(["Tea"]) },
  { method: "GET", url: `${API}/items?q=tea`, ...json(["Tea found"]) },
  { method: "POST", url: `${API}/items`, ask: '{"id":"0b0f8f3e-1111-4222-8333-444455556666","name":"Milk"}', ...json({ ok: "Milk" }) },
  { method: "GET", url: `${API}/items`, ...json(["Tea", "Milk"]) },
  { method: "POST", url: `${API}/items`, ask: '{"id":"0b0f8f3e-1111-4222-8333-444455557777","name":"Bread"}', ...json({ ok: "Bread" }) },
  { method: "GET", url: `${API}/items`, ...json(["Tea", "Milk", "Bread"]) },
  { method: "GET", url: `${API}/job`, ...json("waiting") }, { method: "GET", url: `${API}/job`, ...json("done") },
  { method: "GET", url: `${API}/live`, status: 200, type: "text/event-stream", body: "data: one\n\nevent: word\ndata: two\ndata: lines\n\n" },
  { method: "GET", url: `${API}/users/torinao-abcdefghij`, ...json("person") },
  { method: "GET", url: `${API}/photo`, status: 200, type: "image/png", body: Buffer.from("not really a picture").toString("base64"), binary: true },
  { method: "GET", url: "https://cdn.shop.test/logo?v=2", status: 200, type: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="7" height="5"/>' },
  { method: "GET", url: "https://other.shop.test/items", ...json("another server") },
  { method: "DELETE", url: `${API}/items/1`, status: 204, type: "", body: "" },
  { method: "GET", url: `${API}/gone`, status: 404, type: "application/json", body: '{"error":"gone"}' },
];
const saved = { about: "", date: "2026-01-02T10:00:00.000Z", local: [{ name: "theme", value: "dark" }], session: [{ name: "login", value: "yes" }], cookies: [{ name: "seen", value: "1" }], answers };
const HTML = `<!doctype html><html><head><title>Shop</title><script type="module" src="/shop/assets/app.js"></script></head><body><h1>Shop</h1></body></html>`;
const APP = `window.ready={local:localStorage.getItem("theme"),session:sessionStorage.login,cookie:document.cookie,date:new Date().toISOString().slice(0,16),path:location.pathname};`;

async function project(config = "", recording = saved) {
  const root = await mkdtemp(join(tmpdir(), "torinao-demo-"));
  await mkdir(join(root, "dist/assets"), { recursive: true }); await mkdir(join(root, ".torinao"));
  await writeFile(join(root, "dist/index.html"), HTML); await writeFile(join(root, "dist/assets/app.js"), APP); await writeFile(join(root, "dist/words.json"), '"from the build"');
  await writeFile(join(root, ".torinao/shop.json"), JSON.stringify(recording));
  return { root, config: parseConfig(`url: http://localhost:1\nlocalStorage: { look: "{theme}" }\nshots:\n  - name: plain\n  - name: shop\n    page: /list?tab=1\n    answers: .torinao/shop.json\n${config}`) };
}
const quiet = { out: "demo-site", say: () => {} };
let browser, demo, folder, said = "";
before(async () => {
  // Visitors come with any browser: TORINAO_DEMO_BROWSER=webkit or firefox runs these tests in theirs.
  browser = await engines[process.env.TORINAO_DEMO_BROWSER ?? "chromium"].launch();
  const { root, config } = await project();
  const made = await makeDemo(root, config, "shop", { ...quiet, say: text => { said += text + "\n"; } });
  folder = made.folder; assert.equal(made.base, "/shop/");
  demo = await serveDemo(made.folder, made.base);
});
after(async () => { demo?.close(); await browser?.close(); });

// Opens the demo, and fails if anything at all tries to leave it.
async function visit(use, path = "", allowed = "") {
  const context = await browser.newContext(), page = await context.newPage(), out = [], origin = new URL(demo.url).origin;
  context.on("request", request => { if (/^http/.test(request.url()) && new URL(request.url()).origin !== origin && new URL(request.url()).host !== allowed) out.push(request.url()); });
  await page.goto(demo.url + path, { waitUntil: "load" });
  try { await use(page); } finally { await context.close(); }
  assert.deepEqual(out, []);
}
const get = (page, path, init) => page.evaluate(async ([url, init]) => { const answer = await fetch(url, init); return { status: answer.status, body: await answer.text() }; }, [API + path, init]);
const add = (page, name, id = crypto.randomUUID()) => get(page, "/items", { method: "POST", body: JSON.stringify({ id, name }) });
const items = async page => JSON.parse((await get(page, "/items")).body);

test("the app starts signed in, at the time and the page of the recording", () => visit(async page => {
  assert.deepEqual(await page.evaluate(() => window.ready), { local: "dark", session: "yes", cookie: "seen=1", date: "2026-01-02T10:00", path: "/shop/list" });
}));
test("an address inside the app opens too, as static hosts do it", () => visit(async page => {
  assert.equal(await page.evaluate(() => window.ready.path), "/shop/other/page");
}, "other/page"));
test("what the visitor has stored for this address is neither read nor changed", async () => {
  const context = await browser.newContext(), page = await context.newPage();
  // A page of the same address that is not the demo.
  await page.route("**/mine", route => route.fulfill({ contentType: "text/html", body: "<p>mine" }));
  const mine = new URL("/mine", demo.url).href;
  await page.goto(mine); await page.evaluate(() => { localStorage.theme = "my own"; localStorage.other = "x"; document.cookie = "seen=mine; path=/"; });
  await page.goto(demo.url);
  assert.deepEqual(await page.evaluate(() => { const was = [localStorage.theme, localStorage.length, Object.keys(localStorage)]; localStorage.setItem("theme", "light"); document.cookie = "seen=2"; localStorage.removeItem("nothing"); return was; }), ["dark", 2, ["theme", "look"]]);
  await page.reload();
  assert.deepEqual(await page.evaluate(() => [localStorage.theme, document.cookie]), ["light", "seen=2"]);
  await page.goto(mine);
  assert.deepEqual(await page.evaluate(() => [localStorage.theme, localStorage.other, document.cookie]), ["my own", "x", "seen=mine"]);
  await context.close();
});
test("the visitor sees what follows from what they did, not what was recorded later", () => visit(async page => {
  assert.deepEqual(await items(page), ["Tea"]); assert.deepEqual(await items(page), ["Tea"]);
  assert.equal((await add(page, "Milk")).body, '{"ok":"Milk"}');
  assert.deepEqual(await items(page), ["Tea", "Milk"]); assert.deepEqual(await items(page), ["Tea", "Milk"]);
  await page.reload();
  assert.deepEqual(await items(page), ["Tea", "Milk"]);
  await add(page, "Bread"); assert.deepEqual(await items(page), ["Tea", "Milk", "Bread"]);
}));
test("a question nobody recorded does not get the answer to another one", () => visit(async page => {
  assert.equal((await add(page, "Cheese")).status, 503);
  assert.equal((await get(page, "/items?q=coffee")).status, 503); assert.equal((await get(page, "/items?q=tea")).body, '["Tea found"]');
  assert.equal((await get(page, "/nothing")).status, 503);
  // An id the recording knows is a real choice, unlike one the app has just made up.
  assert.equal((await add(page, "Milk", "0b0f8f3e-1111-4222-8333-444455557777")).status, 503);
}));
test("the visitor is told what they can do instead", () => visit(async page => {
  await page.evaluate(api => { document.body.innerHTML = "<button>Add</button>"; document.querySelector("button").onclick = () => fetch(api + "/items", { method: "POST", body: '{"id":"9b0f8f3e-1111-4222-8333-444455556666","name":"Cheese"}' }); }, API);
  await page.getByRole("button", { name: "Add" }).click();
  await page.getByText("This demo only has what was recorded. Try: “Milk” or “Bread”").waitFor();
}));
// What an app leaves behind when it did not expect a failed answer.
const failing = (page, left) => page.evaluate(async ([url, left]) => { await fetch(url, { method: "POST", body: '{"id":"0b0f8f3e-1111-4222-8333-444455559999","name":"Coffee"}' }); document.body.innerHTML = left; }, [`${API}/items`, left]);
const card = page => page.locator("torinao-demo section");
test("when the app stops at something nobody recorded, the visitor is told why and can start over", async () => {
  for (const left of ['<div id="root"></div>', "<h1>This page couldn\u2019t load</h1><button>Reload</button>", "<h2>Unexpected Application Error!</h2><pre>e.map is not a function</pre>"]) await visit(async page => {
    await add(page, "Milk"); assert.deepEqual(await items(page), ["Tea", "Milk"]);
    await failing(page, left); await card(page).waitFor();
    assert.match(await card(page).innerText(), /not part of this demo[^]*Try: [^]*Milk/); assert.equal(await page.locator("torinao-demo p").isVisible(), false);
    await Promise.all([page.waitForEvent("load"), page.keyboard.press("Enter")]);
    await page.getByRole("heading", { name: "Shop" }).waitFor(); assert.equal(await card(page).isVisible(), false); assert.deepEqual(await items(page), ["Tea"]);
  });
});
test("an app that goes on is left alone", () => visit(async page => {
  await failing(page, "<h1>Shop</h1><p>Could not add Coffee</p>"); await page.waitForTimeout(1600); assert.equal(await card(page).isVisible(), false);
  // Empty only for a moment, as between two pages.
  await failing(page, ""); await page.waitForTimeout(400); await page.evaluate(() => { document.body.innerHTML = "<h1>Next page</h1>"; }); await page.waitForTimeout(1300); assert.equal(await card(page).isVisible(), false);
  // It was only slow: the note goes away again.
  await failing(page, ""); await card(page).waitFor(); await page.evaluate(() => { document.body.innerHTML = "<h1>Here at last</h1>"; }); await card(page).waitFor({ state: "hidden" });
}));
test("asking again shows progress, and stand-ins, files, errors and empty answers work", () => visit(async page => {
  await add(page, "Bread");
  assert.deepEqual([(await get(page, "/job")).body, (await get(page, "/job")).body, (await get(page, "/job")).body], ['"waiting"', '"done"', '"done"']);
  assert.equal((await get(page, "/users/Xk29fjQ02mvBz81LqP")).body, '"person"');
  assert.equal((await get(page, "/photo")).body, "not really a picture");
  assert.equal((await get(page, "/items/1", { method: "DELETE" })).status, 204);
  assert.deepEqual(await get(page, "/gone"), { status: 404, body: '{"error":"gone"}' });
  assert.equal(await page.evaluate(() => fetch("/shop/words.json").then(answer => answer.json())), "from the build");
}));
test("two servers with the same address keep their own answers", () => visit(async page => {
  assert.equal(await page.evaluate(() => fetch("https://other.shop.test/items").then(answer => answer.json())), "another server"); assert.deepEqual(await items(page), ["Tea"]);
}));
test("pictures that needed the login are shown, however the app puts them there", () => visit(async page => {
  const widths = await page.evaluate(async () => {
    const logo = "https://cdn.shop.test/logo?v=2", all = [new Image(), document.createElement("img"), document.createElement("img")];
    all[0].src = logo; all[1].setAttribute("src", logo); all[2].srcset = `${logo} 2x`; document.body.append(...all);
    // Safari starts to load a picture in written HTML before anyone can step in. The visitor still sees the recorded one.
    const box = document.createElement("div"); box.innerHTML = `<p><img src="${logo.replace("cdn.", "img.")}"></p>`; document.body.append(box);
    for (let i = 0; i < 100 && ![...document.images].every(image => image.naturalWidth); i++) await new Promise(done => setTimeout(done, 20));
    return [...document.images].map(image => image.naturalWidth > 0 && new URL(image.currentSrc).pathname);
  });
  assert.deepEqual(widths, Array(4).fill("/shop/torinao-demo/2.svg"));
}, "", "img.shop.test"));
test("a setting from shots.yml is in place", () => visit(async page => { assert.equal(await page.evaluate(() => localStorage.look), "light"); }));
test("older ways to ask work as well", () => visit(async page => {
  const ask = (path, type) => page.evaluate(([url, type]) => new Promise(done => {
    const request = new XMLHttpRequest(), states = []; request.open("GET", url); if (type) request.responseType = type;
    request.onreadystatechange = () => states.push(request.readyState);
    request.onloadend = () => done({ status: request.status, body: request.response, type: request.getResponseHeader("Content-Type"), states }); request.send();
  }), [API + path, type]);
  assert.deepEqual(await ask("/items"), { status: 200, body: '["Tea"]', type: "application/json", states: [2, 3, 4] });
  assert.deepEqual((await ask("/items", "json")).body, ["Tea"]); assert.equal((await ask("/nothing")).status, 503);
  assert.deepEqual(await page.evaluate(api => new Promise(done => {
    const heard = [], source = new EventSource(api + "/live"); source.onmessage = event => heard.push(event.data);
    source.addEventListener("word", event => { heard.push(event.data); source.close(); done([...heard, source.readyState]); });
  }), API), ["one", "two\nlines", 2]);
}));
test("a tab left open for hours is still at the time of the recording", () => visit(async page => {
  await page.evaluate(() => {
    // A frame reaches the real storage, where the demo keeps when it began.
    const frame = document.createElement("iframe"); document.body.append(frame);
    const kept = frame.contentWindow.sessionStorage, key = Object.keys(kept).find(name => name.startsWith("torinao-demo:")), state = JSON.parse(kept[key]);
    kept[key] = JSON.stringify({ ...state, shift: state.shift + 3 * 3600_000 });
  });
  await page.reload();
  const minutes = await page.evaluate(() => (Date.now() - Date.parse("2026-01-02T10:00:00Z")) / 60_000);
  assert.ok(minutes >= 5 && minutes < 10.1, `${minutes} minutes`);
}));
test("a request that is given up stops", () => visit(async page => {
  assert.equal(await page.evaluate(async api => { const stop = new AbortController(), asked = fetch(api + "/live", { signal: stop.signal }).then(answer => answer.text()); setTimeout(() => stop.abort(), 5); return asked.catch(error => error.name); }, API), "AbortError");
}));
test("the browser itself refuses what gets past the demo", () => visit(async page => {
  const real = createServer((_, response) => { hits++; response.setHeader("access-control-allow-origin", "*"); response.end(); }); let hits = 0;
  await new Promise(done => real.listen(0, done));
  // A frame has its own untouched fetch, but lives under the same rule.
  const result = await page.evaluate(url => { const frame = document.createElement("iframe"); document.body.append(frame); return frame.contentWindow.fetch(url).then(() => "sent", () => "refused"); }, `http://localhost:${real.address().port}/`);
  real.closeAllConnections(); real.close(); assert.deepEqual([result, hits], ["refused", 0]);
}));
test("says what becomes public, and keeps files out of the script", async () => {
  assert.match(said, /GET api\.shop\.test\/items {2}×4/); assert.match(said, /FILE anyone can download: torinao-demo\/1\.png {2}20 B {2}\(from \/photo\)/);
  assert.equal(await readFile(join(folder, "torinao-demo/1.png"), "utf8"), "not really a picture"); assert.ok(existsSync(join(folder, "404.html")));
});
test("the preview gives out nothing but the demo, and the demo holds no hidden files", async () => {
  const { root, config } = await project(); await writeFile(join(root, "dist/.env"), "KEY=1"); await writeFile(join(root, "private.txt"), "private");
  const lines = [], { folder } = await makeDemo(root, config, "shop", { ...quiet, say: text => lines.push(text) }), here = await serveDemo(folder, "/"), { port } = new URL(here.url);
  assert.ok(!existsSync(join(folder, ".env"))); assert.match(lines.join("\n"), /KEPT IN THE BROWSER theme, login, seen, look/);
  const ask = path => new Promise((done, fail) => request({ port, path, host: "127.0.0.1" }, answer => { let text = ""; answer.on("data", part => { text += part; }); answer.on("end", () => done(text)); }).on("error", fail).end());
  try { for (const path of ["/../private.txt", "/..%2fprivate.txt", "/%2e%2e/private.txt", "/..%5cprivate.txt", "//../private.txt", "/%00", "/%", "/C:/Windows/win.ini"]) assert.doesNotMatch(await ask(path), /^private|\[fonts\]/, path); } finally { here.close(); }
});
test("a secret that shots.yml puts in the browser does not get into the demo", async () => {
  const { root, config } = await project(), lines = [], secret = "tok_" + "9f3a"; config.localStorage = { token: secret, look: "{theme}", user: JSON.stringify({ mail: "ada@lovelace.org", apiKey: secret }) };
  const { folder } = await makeDemo(root, config, "shop", { ...quiet, say: text => lines.push(text) }), made = await readFile(join(folder, "torinao-demo.js"), "utf8");
  assert.ok(!made.includes(secret) && !made.includes("lovelace")); assert.ok(made.includes("{theme}")); assert.match(lines.join("\n"), /token, user under localStorage in shots\.yml looked like a secret/);
});
test("never replaces a folder it did not make, and explains what is missing", async () => {
  const { root, config } = await project(), make = (name, options) => makeDemo(root, config, name, { ...quiet, ...options });
  await assert.rejects(make("nope"), /no shot called "nope"/); await assert.rejects(make("plain"), /no saved answers/); await assert.rejects(make("shop", { build: "out" }), /There is no index.html in out/);
  for (const out of [".", "..", "dist", "dist/demo"]) await assert.rejects(make("shop", { out }), /not a good place/);
  await mkdir(join(root, "work")); await writeFile(join(root, "work/notes.txt"), "keep me");
  await assert.rejects(make("shop", { out: "work" }), /already has other files/); assert.equal(await readFile(join(root, "work/notes.txt"), "utf8"), "keep me");
  await assert.rejects(make("shop", { out: "work/notes.txt" }), /is a file/);
  await make("shop"); await make("shop");
});
test("an app with a file for every page starts on the right one, however the file is called", async () => {
  for (const [file, page] of [["list/index.html", "/list"], ["list.html", "/list"]]) {
    const { root, config } = await project(); await mkdir(join(root, "dist/list")); await writeFile(join(root, "dist/list/data.txt"), "x"); await writeFile(join(root, "dist", file), HTML.replace("<h1>Shop", "<h1>The list")); config.shots[1].page = page;
    const { folder, base } = await makeDemo(root, config, "shop", quiet), here = await serveDemo(folder, base), view = await browser.newPage();
    try { await view.goto(here.url); await view.getByText("The list").waitFor({ timeout: 5000 }); assert.deepEqual(await items(view), ["Tea"]); assert.equal(await view.evaluate(() => fetch("/shop/", { method: "HEAD" }).then(answer => answer.status)), 200); } finally { await view.close(); here.close(); }
  }
});
test("unusual ways to reach storage, the date and an answer work as well", () => visit(async page => {
  assert.deepEqual(await page.evaluate(url => {
    const old = new XMLHttpRequest(); old.open("GET", url, false); old.send(); Storage.prototype.setItem.call(localStorage, "mine", "1");
    return [old.status, old.responseText, Storage.prototype.getItem.call(localStorage, "theme"), localStorage.mine, new Date().constructor === Date, new Intl.DateTimeFormat("en", { timeZone: "UTC" }).format(), "onloadend" in old];
  }, API + "/items"), [200, '["Tea"]', "dark", "1", true, "1/2/2026", true]);
}));
test("a form that would leave for the server stays, and says so", () => visit(async page => {
  await page.evaluate(() => { document.body.innerHTML = '<form method="post" action="/save"><button>Save</button></form>'; }); const before = page.url();
  await page.getByRole("button", { name: "Save" }).click(); await page.getByText("That is not part of this demo.").waitFor(); assert.equal(page.url(), before);
  await page.evaluate(() => { document.forms[0].action = "https://api.shop.test/save"; document.forms[0].submit(); }); await page.waitForTimeout(200); assert.equal(page.url(), before);
}));
test("works where storage is blocked, such as in a frame on another site", async () => {
  const page = await browser.newPage(); await page.addInitScript(() => { for (const name of ["localStorage", "sessionStorage"]) Object.defineProperty(window, name, { configurable: true, get() { throw new DOMException("blocked", "SecurityError"); } }); });
  try { await page.goto(demo.url); assert.equal(await page.evaluate(() => window.ready.local), "dark"); assert.deepEqual(await items(page), ["Tea"]); } finally { await page.close(); }
});
test("works in a frame that is kept apart from everything, as some sites show pages of others", async () => {
  const context = await browser.newContext(), page = await context.newPage(), errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.setContent(`<iframe sandbox="allow-scripts" src="${demo.url}"></iframe>`); const frame = page.frameLocator("iframe");
  try { await frame.getByRole("button", { name: "Start over" }).first().waitFor(); assert.deepEqual(errors, []); } finally { await context.close(); }
});
test("finds where the app expects to live", () => {
  const files = ["index.html", "assets/a.js", "a.js"];
  assert.equal(baseOf('<script src="/assets/a.js">', files), "/"); assert.equal(baseOf('<script src="/x/y/assets/a.js?v=1">', files), "/x/y/");
  assert.equal(baseOf('<base href="/angular/"><script src="a.js">', files), "/angular/");
  assert.equal(baseOf('<script src="./assets/a.js">', files), "./"); assert.equal(baseOf('<script src="https://cdn.test/a.js"></script>', files), "/");
});
test("finds the built app where the usual tools put it", async () => {
  const root = await mkdtemp(join(tmpdir(), "torinao-build-")), put = async folder => { await mkdir(join(root, folder), { recursive: true }); await writeFile(join(root, folder, "index.html"), ""); };
  assert.equal(await findBuild(root), null);
  await put("dist/shop/browser"); assert.equal(await findBuild(root), "dist/shop/browser"); await put("build"); assert.equal(await findBuild(root), "build"); await put("dist"); assert.equal(await findBuild(root), "dist");
});
test("works in any folder when the build says so, on pages inside folders too", async () => {
  const { root, config } = await project();
  await mkdir(join(root, "dist/help")); await writeFile(join(root, "dist/index.html"), HTML.replace("/shop/", "./")); await writeFile(join(root, "dist/help/index.html"), HTML.replace("/shop/", "../"));
  const { folder, base } = await makeDemo(root, config, "shop", quiet), here = await serveDemo(folder, base); assert.equal(base, "./");
  const page = await browser.newPage();
  try { await page.goto(here.url + "help/"); assert.equal(await page.evaluate(() => window.ready.local), "dark"); assert.deepEqual(await items(page), ["Tea"]); } finally { await page.close(); here.close(); }
});
test("the app's own server and another one with the same address keep their own answers in a demo", async () => {
  const own = { ...saved, app: "https://shop.test", answers: [{ method: "GET", url: "https://pay.test/status", ...json("pay") }, { method: "GET", url: "https://shop.test/status", ...json("shop") }] };
  const { root, config } = await project("", own), made = await makeDemo(root, config, "shop", quiet), running = await serveDemo(made.folder, made.base), page = await browser.newPage();
  try {
    await page.goto(running.url); const ask = url => page.evaluate(async url => (await fetch(url)).json(), url);
    assert.deepEqual([await ask("/status"), await ask("https://pay.test/status")], ["shop", "pay"]);
  } finally { await page.close(); running.close(); }
});
