import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import * as engines from "playwright";
import { makeBoth } from "../dist/both.js";
import { publishBoth } from "../dist/both-publish.js";
import { testBoth } from "../dist/both-test.js";
import { parseConfig } from "../dist/config.js";
import { GitHub } from "../dist/github.js";

// Taken from the answer of the frame in which GitHub shows such a page.
const RULES = "object-src 'none'; style-src 'unsafe-inline'; default-src 'none'; base-uri 'none'; child-src 'none'; media-src 'none'; form-action 'none'; frame-src 'none'; img-src data: blob:; manifest-src 'none'; worker-src 'none'; connect-src 'none'; font-src data:; script-src 'unsafe-inline'; sandbox allow-scripts";
const json = body => ({ status: 200, type: "application/json", body: JSON.stringify(body) });
const saved = { about: "", date: "2026-01-02T10:00:00.000Z", app: "http://localhost:3000", local: [{ name: "theme", value: "dark" }], session: [], cookies: [], answers: [
  { method: "GET", url: "http://localhost:3000/api/teas", ...json(["Sencha", "Assam"]) },
  { method: "POST", url: "http://localhost:3000/api/teas", ask: '{"name":"Oolong"}', ...json(["Sencha", "Assam", "Oolong"]) },
  { method: "DELETE", url: "http://localhost:3000/api/teas/Assam", ...json(["Sencha", "Oolong"]) },
] };
// An app that leans on everything this frame does not have: an address, a history, files, forms and questions.
const app = ({ send, order, extra = "" }) => ({
  "index.html": `<!doctype html><html lang="en" class="from-html"><head><title>Teas</title><!-- a note --><script>var early = localStorage.theme; function helper() { return "helped"; }</script><link rel="stylesheet" href="/assets/app.css"><link rel="modulepreload" href="/assets/lazy.js"><script type="module" src="/assets/app.js"></script><script src="/assets/classic.js" defer></script></head><body><div id="root"></div><script type="application/json" id="settings">{"a":1}</script></body></html>`,
  "about/index.html": `<!doctype html><html><head><title>About</title></head><body><h1>About page</h1><p id="p"></p><a href="/">Home</a><script>document.getElementById("p").textContent = location.pathname + " " + localStorage.getItem("seen") + " " + document.currentScript.tagName;</script></body></html>`,
  "assets/app.css": `@font-face{font-family:Own;src:url(own.woff2)}body{font-family:Own,sans-serif;background:url("/assets/dot.svg")}h1{color:rgb(1, 2, 3)}`,
  "assets/own.woff2": "not a font", "assets/film.mp4": "not a film",
  "assets/dot.svg": `<svg xmlns="http://www.w3.org/2000/svg" width="6" height="4"/>`,
  "assets/more.js": `window.more = "loaded " + document.currentScript.src;`,
  "assets/classic.js": `var fromClassic = helper(); (function () { var s = document.createElement("script"); s.src = "/assets/more.js"; s.onload = function () { window.moreDone = true; }; document.head.appendChild(s); })();`,
  "assets/lazy.css": `#lazy{color:rgb(9, 8, 7)}`,
  "assets/lazy.js": `import { shared } from "./shared.js"; const history = "a name of its own"; export default () => shared + history.length;`,
  "assets/shared.js": `export const shared = "lazy part ";`,
  "assets/app.js": `import { shared } from "./shared.js";
const root = document.getElementById("root"), here = await Promise.resolve(import.meta.url); window.ready = { path: location.pathname, origin: location.origin === window.location.origin && document.location.href === location.href, here, early, theme: localStorage.getItem("theme"), base: document.baseURI, same: window === self && window.window === window && document.defaultView === window, html: document.documentElement.className };
const get = (path = "", init) => fetch("/api/teas" + path, init).then(answer => { if (!answer.ok) throw new Error("failed"); return answer.json(); });
let teas = await get();
const row = tea => "<li><b>" + tea + "</b> <button class=x>Remove</button></li>";
const pages = {
  "/": () => '<h1>Teas</h1><img alt="Dot" src="/assets/dot.svg"><ul>' + ${order} .map(row).join("") + '</ul><form><label>New tea <input name="tea" required></label> <button>${send}</button></form>${extra}<label><input type="checkbox" id="c"> Only green</label><select aria-label="Sort"><option value="1">Name</option><option value="2">Price</option></select><div class="card" style="cursor:pointer"><p>Open the card</p></div><a href="/list?sort=1">List</a> <a href="/about">About</a> <a href="https://example.com/x">Elsewhere</a><p id="said"></p><p id="lazy"></p>',
  "/list": () => "<h1>List " + location.search + "</h1><button id=back>Back</button><a href='#end'>Down</a>",
};
const draw = () => { root.innerHTML = pages[location.pathname](); };
const say = text => { document.getElementById("said").textContent = text; };
addEventListener("popstate", draw);
root.addEventListener("click", async event => {
  const link = event.target.closest("a"); if (link && link.origin === location.origin && link.pathname === "/list" && !link.hash) { event.preventDefault(); history.pushState({ n: 1 }, "", link.href); return draw(); }
  if (event.target.id === "back") return history.back();
  if (event.target.closest(".card")) { const part = await import("./lazy.js"); const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "/assets/lazy.css"; await new Promise(done => { css.onload = done; document.head.appendChild(css); }); document.getElementById("lazy").textContent = part.default(); }
  if (event.target.className === "x" && confirm("Sure?")) { const tea = event.target.closest("li").querySelector("b").textContent; try { teas = await get("/" + tea, { method: "DELETE" }); draw(); say("Removed " + tea); } catch { say("Could not remove " + tea); } }
});
root.addEventListener("submit", async event => { event.preventDefault(); const name = new FormData(event.target).get("tea"); teas = await get("", { method: "POST", body: JSON.stringify({ name }) }); draw(); say("Added " + name + " by " + event.submitter?.textContent); });
root.addEventListener("change", event => { if (event.target.id === "c") say("Green: " + event.target.checked); if (event.target.tagName === "SELECT") say("Sorted: " + event.target.value); });
// Like the lists of many component libraries: open when the button goes down, and gone before there is a click.
const opener = document.createElement("button"); opener.textContent = "Kind"; document.body.append(opener); let menu = null;
const shut = () => { menu?.remove(); menu = null; };
opener.addEventListener("pointerdown", () => { menu = document.createElement("div"); menu.setAttribute("role", "listbox"); menu.innerHTML = '<div role="option" tabindex="-1">Green</div><div role="option" tabindex="-1">Black</div>'; document.body.append(menu); setTimeout(() => menu?.children[0].focus());
  for (const item of menu.children) item.addEventListener("pointerup", () => { say("Kind: " + item.textContent); shut(); }); menu.addEventListener("keydown", event => { if (event.key === "Escape") shut(); }); });
addEventListener("blur", event => { if (event.target === window) shut(); });
// Drawn anew while the other side presses it. One listener is for the whole box, as in React.
let count = 0; const busy = document.body.appendChild(document.createElement("div")), fresh = () => { busy.innerHTML = "<button>Count</button>"; }; fresh(); document.body.append(Object.assign(document.createElement("p"), { id: "count" }));
busy.addEventListener("pointerdown", event => { if (!event.isTrusted && !busy.calm) { busy.calm = true; setTimeout(fresh, 15); setTimeout(() => { busy.calm = false; }, 60); } }); busy.addEventListener("click", event => { if (event.target.tagName === "BUTTON") document.getElementById("count").textContent = "Counted " + ++count; });
localStorage.setItem("seen", "yes"); draw();`,
});
const old = app({ send: "Add tea", order: "teas" }), fresh = app({ send: "Save", order: "[...teas].reverse()", extra: "<button>Export</button>" });
const put = async (root, files) => { for (const [name, text] of Object.entries(files)) { await mkdir(dirname(join(root, name)), { recursive: true }); await writeFile(join(root, name), text); } };
async function project(steps = "") {
  const root = await mkdtemp(join(tmpdir(), "torinao-both-test-"));
  await put(join(root, "old"), old); await put(join(root, "dist"), fresh); await put(root, { ".torinao/teas.json": JSON.stringify(saved) });
  return { root, config: parseConfig(`url: http://localhost:3000\nshots:\n  - name: teas\n    answers: .torinao/teas.json\n${steps}`) };
}
const said = [];
let browser, server, address, file, made;
before(async () => {
  browser = await engines[process.env.TORINAO_DEMO_BROWSER ?? "chromium"].launch();
  made = await project("    steps:\n      - type: { into: New tea, text: Oolong }\n");
  ({ file } = await makeBoth(made.root, made.config, "teas", { before: "old", out: "both.html", say: text => said.push(text) }));
  // GitHub gives the page to a frame like this one, which puts it in as text.
  server = createServer(async (request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    if (request.url === "/page") return response.end(await readFile(file));
    if (request.url === "/frame") { response.setHeader("content-security-policy", RULES); return response.end(`<!doctype html><body><script>onmessage=e=>{if(e.source===parent){onmessage=null;document.body.innerHTML=e.data}};parent.postMessage(1,"*")</script>`); }
    response.end(`<!doctype html><body style="margin:0"><iframe sandbox="allow-scripts" src="/frame" style="width:1400px;height:900px;border:0"></iframe><script>onmessage=async()=>document.querySelector("iframe").contentWindow.postMessage(await(await fetch("/page")).text(),"*")</script>`);
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done)); address = `http://127.0.0.1:${server.address().port}/`;
});
after(async () => { await browser?.close(); server?.closeAllConnections(); server?.close(); });

async function look(use) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } }), page = await context.newPage(), out = [], errors = [];
  context.on("request", request => { if (/^http/.test(request.url()) && !request.url().startsWith(address)) out.push(request.url()); });
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(address);
  const shell = page.frameLocator("iframe"), [was, now] = ["Before", "After"].map(name => shell.frameLocator(`iframe[title="${name}"]`));
  try { for (const side of [was, now]) await side.getByRole("heading", { name: "Teas" }).waitFor({ timeout: 15000 }); await use({ page, shell, was, now }); assert.deepEqual(errors, []); assert.deepEqual(out, []); } finally { await context.close(); }
}
const teas = side => side.locator("li b").allTextContents();

test("both versions run in GitHub's frame, with an address, files and settings of their own", () => look(async ({ was, now, shell }) => {
  for (const side of [was, now]) {
    const seen = await side.locator("body").evaluate(() => window.ready);
    assert.deepEqual(seen, { path: "/", origin: true, here: "http://app.torinao.test/assets/app.js", early: "dark", theme: "dark", base: "http://app.torinao.test/", same: true, html: "from-html" });
    await side.locator("body").evaluate(async () => { for (let i = 0; i < 40 && !window.moreDone; i++) await new Promise(done => setTimeout(done, 50)); });
    assert.deepEqual(await side.locator("body").evaluate(() => [window.more, window.moreDone, window.fromClassic, getComputedStyle(document.querySelector("h1")).color, /^url\("data:image\/svg/.test(getComputedStyle(document.body).backgroundImage), document.querySelector("img").naturalWidth, document.getElementById("settings").textContent]), ["loaded http://app.torinao.test/assets/more.js", true, "helped", "rgb(1, 2, 3)", true, 6, '{"a":1}']);
  }
  assert.deepEqual(await shell.locator(".where").allTextContents(), ["/", "/"]);
}));
test("what is typed and pressed in one also happens in the other, wherever it is there", () => look(async ({ page, was, now }) => {
  assert.deepEqual([await teas(was), await teas(now)], [["Sencha", "Assam"], ["Assam", "Sencha"]]);
  // Typed on the right, sent with Enter.
  await now.getByLabel("New tea").click(); await page.keyboard.type("Oolong"); for (let i = 0; i < 40 && await was.getByLabel("New tea").inputValue() !== "Oolong"; i++) await page.waitForTimeout(50); assert.equal(await was.getByLabel("New tea").inputValue(), "Oolong");
  // The button has another name there, so it is the old side that sends.
  await was.getByRole("button", { name: "Add tea" }).click(); await was.getByText("Added Oolong by Add tea").waitFor();
  await page.keyboard.press("Tab"); await now.getByRole("button", { name: "Save" }).click(); await now.getByText("Added Oolong by Save").waitFor();
  // Every row has the same button, and the rows are in another order. The one in the same row is meant.
  await now.locator("li", { hasText: "Assam" }).getByRole("button").click();
  for (const side of [was, now]) await side.getByText("Removed Assam").waitFor(); assert.deepEqual([await teas(was), await teas(now)], [["Sencha", "Oolong"], ["Oolong", "Sencha"]]);
}));
test("boxes, lists and things that only look like buttons are followed too", () => look(async ({ page, was, now }) => {
  await now.getByText("Only green").click(); for (const side of [was, now]) { await side.getByText("Green: true").waitFor(); assert.equal(await side.locator("#c").isChecked(), true); }
  await now.getByLabel("Sort").focus(); await page.keyboard.type("Price"); for (const side of [was, now]) await side.getByText("Sorted: 2").waitFor();
  await now.getByText("Open the card").click(); for (const side of [was, now]) { await side.getByText("lazy part 17").waitFor(); assert.equal(await side.locator("#lazy").evaluate(el => getComputedStyle(el).color), "rgb(9, 8, 7)"); }
}));
test("the side that follows does not take the keyboard away, so menus stay open", () => look(async ({ page, was, now }) => {
  const options = side => side.locator("[role=option]").count();
  await now.getByRole("button", { name: "Kind" }).click(); await was.getByRole("option", { name: "Black" }).waitFor(); await page.waitForTimeout(200); assert.deepEqual([await options(was), await options(now)], [2, 2]);
  await page.keyboard.press("Escape"); for (const side of [was, now]) await side.locator("[role=option]").first().waitFor({ state: "detached" });
  await was.getByRole("button", { name: "Kind" }).click(); await now.getByRole("option", { name: "Black" }).waitFor(); await was.getByRole("option", { name: "Black" }).click();
  for (const side of [was, now]) { await side.getByText("Kind: Black").waitFor(); assert.equal(await options(side), 0); }
}));
test("a click is not lost when the page draws the button anew in that moment", () => look(async ({ was, now }) => {
  for (let i = 0; i < 3; i++) await now.getByRole("button", { name: "Count" }).click();
  for (const side of [now, was]) await side.getByText("Counted 3").waitFor({ timeout: 6000 });
}));
test("says what the other version does not have, and presses nothing instead", () => look(async ({ was, now, shell }) => {
  await now.getByRole("button", { name: "Export" }).click(); await shell.getByText("Before: there is no “Export”.").waitFor();
  assert.deepEqual(await teas(was), ["Sencha", "Assam"]); assert.equal(await was.locator("#said").textContent(), "");
}));
test("once something happened in only one version, it stays marked until both start over", () => look(async ({ was, now, shell }) => {
  const mark = shell.locator(".apart:visible"), again = shell.getByRole("button", { name: "Start over" });
  await now.getByRole("button", { name: "Export" }).click(); await shell.getByText("Out of step: no “Export” here").waitFor(); assert.equal(await shell.locator(".pane", { hasText: "Before" }).locator(".apart:visible").count(), 1);
  // Other things that work in both do not take the mark away.
  await now.getByText("Only green").click(); await was.getByText("Green: true").waitFor(); assert.equal(await mark.count(), 1);
  await again.click(); for (const side of [was, now]) await side.getByText("Green: true").waitFor({ state: "detached" }); assert.equal(await mark.count(), 0);
  await shell.getByLabel("Use both at once").uncheck(); await now.getByText("Only green").click(); await shell.getByText("Out of step: only After was used").waitFor(); assert.equal(await mark.count(), 1);
}));
test("on a phone, the version that follows shows what changed", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 640 } }), page = await context.newPage();
  try {
    const { root, config } = await project(), long = name => ({ "index.html": `<!doctype html><html><head><title>x</title><meta name="viewport" content="width=device-width"></head><body>${name}<div style="height:900px">Above</div><ul><li>Sencha</li></ul><div style="height:900px">Below</div><script>addEventListener("click", event => { if (event.target.id === "add") setTimeout(() => { const li = document.createElement("li"); li.textContent = "Oolong"; document.querySelector("ul").append(li); }, 120); });</script></body></html>` });
    await put(join(root, "a"), long('<button id="add">Add</button>')); await put(join(root, "b"), long('<button id="add">Add</button>'));
    const { file } = await makeBoth(root, config, "teas", { before: "a", after: "b", out: "both.html", say() {} }); await page.goto(pathToFileURL(file).href);
    const [was, now] = ["Before", "After"].map(name => page.frameLocator(`iframe[title="${name}"]`)); await was.getByText("Above").waitFor(); await now.getByRole("button", { name: "Add" }).click(); await was.getByText("Oolong").waitFor();
    // The app is not made smaller here, because it has something for phones.
    assert.equal(await page.locator('iframe[title="Before"]').evaluate(el => el.style.transform), "scale(1)");
    const inView = () => was.getByText("Oolong").evaluate(el => { const { top, bottom } = el.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight; });
    for (let i = 0; i < 40 && !await inView(); i++) await page.waitForTimeout(50); assert.ok(await inView());
    // Only inside that version. The page around it, and the one that is used, stay where they are.
    assert.deepEqual([await page.evaluate(() => scrollY), await now.locator("body").evaluate(() => scrollY)], [0, 0]);
  } finally { await context.close(); }
});
test("an answer that already holds something from earlier in the recording says so", () => look(async ({ now }) => {
  const note = now.getByText("In the recording, “Oolong” was there before this, so you see it too.");
  await now.locator("li", { hasText: "Assam" }).getByRole("button").click(); await now.getByText("Removed Assam").waitFor(); await note.waitFor();
}));
test("nothing is said when things happen in the order of the recording", () => look(async ({ now, page }) => {
  await now.getByLabel("New tea").fill("Oolong"); await now.getByRole("button", { name: "Save" }).click(); await now.getByText("Added Oolong by Save").waitFor();
  await now.locator("li", { hasText: "Assam" }).getByRole("button").click(); await now.getByText("Removed Assam").waitFor(); await page.waitForTimeout(200); assert.equal(await now.getByText("In the recording").count(), 0);
}));
test("routers, links, other pages of the site and going back work", () => look(async ({ was, now, shell }) => {
  await now.getByRole("link", { name: "List" }).click(); for (const side of [was, now]) await side.getByText("List ?sort=1").waitFor(); assert.deepEqual(await shell.locator(".where").allTextContents(), ["/list?sort=1", "/list?sort=1"]);
  await was.getByRole("link", { name: "Down" }).click(); await shell.getByText("/list?sort=1#end").nth(1).waitFor();
  await now.getByRole("button", { name: "Back" }).click(); await now.getByRole("button", { name: "Back" }).click(); for (const side of [was, now]) await side.getByRole("heading", { name: "Teas" }).waitFor();
  // A page with a file of its own is opened anew, and what the app kept is still there.
  await now.getByRole("link", { name: "About" }).click(); for (const side of [was, now]) await side.getByText("/about yes SCRIPT").waitFor();
  await was.getByRole("link", { name: "Home" }).click(); for (const side of [was, now]) await side.getByRole("heading", { name: "Teas" }).waitFor();
  await now.getByRole("link", { name: "Elsewhere" }).click(); await shell.getByText("Other sites do not open here: https://example.com/x").waitFor();
}));
test("one version can be shown alone, used alone, and both start over", () => look(async ({ was, now, shell }) => {
  await shell.getByRole("button", { name: "After", exact: true }).click(); assert.equal(await shell.locator('iframe[title="Before"]').isVisible(), false);
  await now.getByText("Only green").click(); await was.getByText("Green: true").waitFor({ state: "attached" });
  await shell.getByRole("button", { name: "Both" }).click(); await shell.getByLabel("Use both at once").uncheck();
  await now.getByRole("link", { name: "List" }).click(); await now.getByText("List ?sort=1").waitFor(); assert.equal(await was.getByRole("heading", { name: "Teas" }).isVisible(), true);
  await shell.getByRole("button", { name: "Start over" }).click(); for (const side of [was, now]) { await side.getByRole("heading", { name: "Teas" }).waitFor(); await side.getByText("Green: true").waitFor({ state: "detached" }); }
}));
test("whichever version is shown, it fills all of its room", async () => {
  for (const viewport of [{ width: 390, height: 760 }, { width: 1200, height: 800 }]) {
    const context = await browser.newContext({ viewport }), page = await context.newPage();
    try {
      await page.goto(pathToFileURL(file).href); await page.frameLocator('iframe[title="After"]').getByRole("heading", { name: "Teas" }).waitFor();
      for (const view of ["Before", "After", "Before", "Both", "After", "Both"]) {
        await page.getByRole("button", { name: view, exact: true }).click(); await page.waitForTimeout(100);
        for (const name of view === "Both" ? ["Before", "After"] : [view]) {
          const off = await page.locator(`iframe[title="${name}"]`).evaluate(el => { const a = el.getBoundingClientRect(), b = el.parentElement.getBoundingClientRect(); return [b.width - a.width, b.height - a.height].map(Math.round); });
          assert.ok(off.every(by => Math.abs(by) < 4), `${viewport.width} wide, ${view}: ${name} leaves ${off} empty`);
        }
      }
    } finally { await context.close(); }
  }
});
test("something that was not recorded is said, as in a live demo", () => look(async ({ was, now }) => {
  await now.locator("li", { hasText: "Sencha" }).getByRole("button").click(); for (const side of [was, now]) await side.getByText("Could not remove Sencha").waitFor();
  await now.getByText("This demo only has what was recorded.").or(now.getByText("That is not part of this demo.")).waitFor(); assert.equal(await now.getByRole("button", { name: "Hide" }).isVisible(), false);
}));

test("the page says what is in it, leaves films out, and holds each file once", async () => {
  const text = await readFile(file, "utf8"); assert.match(text, /Made by torinao compare/); assert.ok(text.length < 200_000, String(text.length));
  assert.match(said.join("\n"), /After has a video or sound, which GitHub does not play/); assert.match(said.join("\n"), /DELETE \/api\/teas\/Assam/);
  await assert.rejects(makeBoth(made.root, made.config, "teas", { before: "nothing", out: "x.html", say() {} }), /no index\.html in nothing/);
  await assert.rejects(makeBoth(made.root, made.config, "teas", { before: "old", out: "folder", say() {} }), /--out is the page/);
});
test("it is tried under GitHub's rules, and a renamed button is a note and not a mistake", async () => {
  const steps = "    steps:\n      - type: { into: New tea, text: Oolong }\n      - click: Export\n      - click: Save\n      - wait: Added Oolong\n      - click: Add tea\n", { root, config } = await project(steps);
  const { file } = await makeBoth(root, config, "teas", { before: "old", out: "both.html", say() {} }), tried = await testBoth(await readFile(file, "utf8"), config.shots[0], root);
  assert.equal(tried.done, 4); assert.match(tried.stopped, /step 5 \(click: Add tea\): could not find "Add tea"/); assert.deepEqual(tried.missed.sort(), ["there is no “Export”", "there is no “Save”"]);
});

test("what the server sent stays data, and no version can reach the page around it", async () => {
  const text = "Tea </script><script>window.ran=1;parent.document.title=1</script><img src=x onerror=window.ran=2> <!-- <script> ' \u2028 \\", { root, config } = await project();
  await put(root, { ".torinao/teas.json": JSON.stringify({ ...saved, local: [{ name: "note", value: text }], answers: [{ method: "GET", url: "http://localhost:3000/api/x", ...json({ text }) }] }) });
  const show = `<!doctype html><html><head><title>x</title></head><body><p id="a"></p><p id="b"></p><script type="module">document.getElementById("a").textContent = (await (await fetch("/api/x")).json()).text; document.getElementById("b").textContent = localStorage.getItem("note"); window.done = 1;</script></body></html>`;
  await put(join(root, "plain"), { "index.html": show });
  const { file } = await makeBoth(root, config, "teas", { before: "plain", after: "plain", out: "both.html", say() {} }), context = await browser.newContext(), page = await context.newPage(), asked = [], blocked = [];
  // Chrome also names what its rules stopped before it went out.
  context.on("requestfinished", request => { if (/^http/.test(request.url())) asked.push(request.url()); }); context.on("requestfailed", request => { if (/^http/.test(request.url())) (request.failure()?.errorText === "csp" ? blocked : asked).push(request.url()); });
  // Here the page is opened as a file, without the frame GitHub puts around it.
  try {
    await page.goto(pathToFileURL(file).href);
    for (const name of ["Before", "After"]) {
      const side = page.frameLocator(`iframe[title="${name}"]`).locator("body"); await side.getByText("Tea").first().waitFor();
      assert.deepEqual(await side.evaluate(() => [document.getElementById("a").textContent, document.getElementById("b").textContent, window.ran]), [text, text, undefined]);
      assert.equal(await side.evaluate(() => { try { return Boolean(Object.getOwnPropertyDescriptor(window, "parent").get.call(window).document); } catch { return false; } }), false);
      await side.evaluate(() => { document.body.append(Object.assign(new Image(), { src: "https://elsewhere.test/seen.png" })); }); await page.waitForTimeout(200);
    }
    assert.equal(await page.title(), "Before and after"); assert.deepEqual(asked, []);
  } finally { await context.close(); }
});

const run = (cwd, ...args) => new Promise(done => execFile(process.execPath, [join(import.meta.dirname, "../dist/cli.js"), ...args], { cwd }, (error, out, err) => done({ code: error?.code ?? 0, text: out + err })));
const git = (cwd, ...args) => new Promise((done, fail) => execFile("git", args, { cwd }, (error, out) => error ? fail(error) : done(out)));
test("--pr writes a workflow whose jobs each may do only what they need", async () => {
  const { root } = await project(), pack = { scripts: { build: "vite build" } };
  await put(root, { "shots.yml": "url: http://localhost:3000\nshots:\n  - name: teas\n    answers: .torinao/teas.json\n", "package.json": JSON.stringify(pack), "package-lock.json": "{}" });
  assert.match((await run(root, "compare", "--pr")).text, /has to be a git repository/); await git(root, "init", "-q"); await git(root, "remote", "add", "origin", "https://github.com/you/teas.git");
  assert.match((await run(root, "compare")).text, /Two versions are needed/); assert.match((await run(root, "compare", "tea", "--pr")).text, /no shot called "tea"\. Did you mean "teas"/);
  const { code, text } = await run(root, "compare", "--pr"); assert.equal(code, 0, text); assert.match(text, /Nothing is on GitHub yet/);
  const flow = await readFile(join(root, ".github/workflows/torinao-compare.yml"), "utf8");
  assert.match(flow, /path: dist\n/); assert.match(flow, /npm ci\n      - run: npm run build/); assert.match(flow, /name: teas\n/); assert.equal(flow.match(/write/g).filter(Boolean).length, 3); assert.match(flow, /\n  publish:[^]*permissions: \{ pull-requests: write \}\n    steps:\n      - uses: Ninjax26\/torinao\/compare\/publish@v0\n$/);
  assert.match((await run(root, "compare", "--pr")).text, /already there/);
  await git(root, "rm", "-q", "--cached", "--ignore-unmatch", "x"); await writeFile(join(root, ".gitignore"), ".torinao\n"); await import("node:fs/promises").then(fs => fs.rm(join(root, ".github"), { recursive: true }));
  assert.match((await run(root, "compare", "--pr")).text, /ignored by git/); assert.equal(existsSync(join(root, ".github")), false);
});
test("the page goes to the Artifacts tab, and one comment leads to it", async () => {
  const asked = [], comments = [];
  const server = createServer(async (request, response) => {
    let body = ""; for await (const part of request) body += part; const data = body && JSON.parse(body); asked.push({ way: `${request.method} ${request.url}`, version: request.headers["x-github-api-version"], data });
    response.setHeader("content-type", "application/json");
    if (request.url.includes("/artifacts/")) return response.end(JSON.stringify({ number: 7 }));
    if (request.method === "POST") { comments.push({ id: 5, user: { type: "Bot" }, body: data.body }); return response.end("{}"); }
    if (request.method === "PATCH") { comments[0].body = data.body; return response.end("{}"); }
    response.end(JSON.stringify(comments));
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  try {
    const github = new GitHub("you/teas", "token", `http://127.0.0.1:${server.address().port}`), input = { github, server: "https://github.com", pull: 3, head: "abcdef1234", html: "<p>hi</p>" };
    assert.equal(await publishBoth(input), "Both versions are on #3."); await publishBoth({ ...input, head: "9999999999" });
    assert.deepEqual(asked[0], { way: "PUT /repos/you/teas/pulls/3/artifacts/Before%20and%20after", version: "2026-03-10", data: { type: "embedded_html", body: "<p>hi</p>", commit_oid: "abcdef1234" } });
    assert.equal(comments.length, 1); assert.match(comments[0].body, /https:\/\/github\.com\/you\/teas\/pull\/3\/artifacts\/7/); assert.match(comments[0].body, /Made at 9999999/);
    await assert.rejects(publishBoth({ ...input, html: "x".repeat(17 * 1024 * 1024) }), /16 MB/);
  } finally { server.close(); }
});
