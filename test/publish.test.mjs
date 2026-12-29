import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { GitHub } from "../dist/github.js";
import { PREVIEWS, publish } from "../dist/publish.js";
import { saveReport } from "../dist/report.js";
import { fakeGitHub } from "./fake-github.mjs";

const png = text => Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from(text)]);
const yml = "url: http://localhost:1\nshots:\n  - name: home\n    themes: [light, dark]\n";
const files = { "shots.yml": yml, "README.md": "# App\n<!-- torinao:home --><!-- /torinao -->\n", "src/app.js": "code", "docs/shots/home-light.png": png("old light"), "docs/shots/home-dark.png": png("old dark"), "docs/shots/torinao.json": "{}" };
const takenOn = { system: "linux-x64", browser: "chromium 150.0.1.2" };
const entry = (file, reason = "pixels", share = .031) => ({ file, reason, share, steady: true });
let folder, github, hub;
before(async () => { folder = await mkdtemp(join(tmpdir(), "torinao-")); });
after(() => rm(folder, { recursive: true, force: true }));
beforeEach(async t => { hub = await fakeGitHub(files); github = new GitHub("me/app", "token", hub.url); await rm(join(folder, "r"), { recursive: true, force: true }); t.after?.(() => hub.close()); });
const go = async (entries, pictures, more = {}, moved = false, failures = []) => {
  if (entries) await saveReport(join(folder, "r"), { takenOn, moved, entries, failures }, new Map(Object.entries(pictures)));
  try { return await publish({ github, server: "https://github.com", sha: hub.refs.get("main"), report: join(folder, "r"), configPath: "shots.yml", branch: "main", ...more }); } finally { hub.close(); }
};
const both = [entry("home-light.png"), entry("home-dark.png", "same", 0)];

test("after a push, only the changed picture and the README are committed", async () => {
  const start = hub.refs.get("main");
  assert.match(await go(both, { "home-light.png": png("new light") }), /Retake 1 picture on main/);
  assert.deepEqual(hub.commits.get(hub.refs.get("main")).parents, [start]);
  assert.ok(hub.read("main", "docs/shots/home-light.png").equals(png("new light")));
  assert.ok(hub.read("main", "docs/shots/home-dark.png").equals(png("old dark")));
  assert.equal(hub.read("main", "src/app.js").toString(), "code");
  assert.match(hub.read("main", "README.md").toString(), /<img .*src="docs\/shots\/home-light.png"/);
});
test("nothing is written when the branch has moved on", async () => {
  const sha = hub.refs.get("main"), now = hub.seed("main", files);
  assert.match(await go(both, { "home-light.png": png("x") }, { sha }), /moved on/);
  assert.equal(hub.refs.get("main"), now); assert.ok(!hub.log.some(line => !line.startsWith("GET")));
});
test("a protected branch gives a clear message", async () => {
  hub.locked.add("main");
  await assert.rejects(go(both, { "home-light.png": png("x") }), /does not accept commits from GitHub Actions/);
});
test("a pull request gets one comment that is kept up to date, and main is untouched", async () => {
  const main = hub.refs.get("main");
  hub.seed(PREVIEWS, Object.fromEntries([...Array(40).keys()].map(i => [`pr-${i + 1}/abc/after-home-light.png`, `p${i}`])));
  const pictures = { "home-light.png": png("new light") };
  await saveReport(join(folder, "r"), { takenOn, moved: false, entries: both }, new Map(Object.entries(pictures)));
  const input = { github, server: "https://github.com", sha: main, report: join(folder, "r"), configPath: "shots.yml", pull: 41 };
  await publish(input); await publish(input);
  assert.equal(hub.refs.get("main"), main); assert.equal(hub.comments.length, 1);
  const place = `pr-41/${main.slice(0, 7)}`, body = hub.comments[0].body;
  assert.match(body, /changes 1 of 2 pictures/); assert.match(body, /3\.1%/);
  assert.ok(body.includes(`https://github.com/me/app/blob/${PREVIEWS}/${place}/before-home-light.png?raw=true`));
  assert.ok(hub.read(PREVIEWS, `${place}/before-home-light.png`).equals(png("old light")));
  assert.ok(hub.read(PREVIEWS, `${place}/after-home-light.png`).equals(png("new light")));
  const kept = new Set([...hub.read(PREVIEWS).keys()].filter(path => path.startsWith("pr-")).map(path => path.split("/")[0]));
  assert.equal(kept.size, 30); assert.ok(kept.has("pr-40") && !kept.has("pr-11"));
  assert.deepEqual(hub.commits.get(hub.refs.get(PREVIEWS)).parents, []);
  await rm(join(folder, "r"), { recursive: true });
  await saveReport(join(folder, "r"), { takenOn, moved: false, entries: [entry("home-light.png", "same", 0), entry("home-dark.png", "same", 0)] }, new Map());
  await publish(input); hub.close();
  assert.equal(hub.comments.length, 1); assert.match(hub.comments[0].body, /up to date/);
});
test("a pull request that changes nothing gets no comment", async () => {
  await go([entry("home-light.png", "same", 0)], {}, { pull: 5 });
  assert.equal(hub.comments.length, 0); assert.ok(!hub.refs.has(PREVIEWS));
});
const broken = [{ file: "home-dark.png", message: "\u001b[2mstep 2\u001b[22m (click: Send): could not find <img src=x> @ada www.evil.example [x](https://evil.example) `\nCall log:\n  - <b>Ada, 4 High Street</b>" }];
test("a pull request is told which pictures could not be taken, as plain text", async () => {
  await go([entry("home-light.png", "same", 0)], {}, { pull: 7 }, false, broken);
  const [{ body }] = hub.comments;
  assert.match(body, /1 picture could not be taken/); assert.match(body, /<code>home-dark\.png<\/code><br><code>step 2 &#40;click&#58; Send&#41;&#58; could not find &#60;img src&#61;x&#62; &#64;ada [^<]*<\/code>/);
  assert.ok(!/High Street|@ada|www\.|https:|<img|\]\(/.test(body), body); assert.ok(!hub.refs.has(PREVIEWS));
});
test("a pull request with changes and failures shows both", async () => {
  await go([entry("home-light.png")], { "home-light.png": png("new light") }, { pull: 8 }, false, broken);
  assert.match(hub.comments[0].body, /changes 1 of 2 pictures[\s\S]*could not be taken[\s\S]*<table>/);
});
test("after a push, what could be taken is saved, and nothing points at a picture that is not there", async () => {
  hub.seed("main", { "shots.yml": yml, "README.md": files["README.md"] });
  assert.match(await go([entry("home-light.png", "new", 1)], { "home-light.png": png("new light") }, {}, false, broken), /Retake 1 picture on main\. 1 could not be taken and was left alone/);
  assert.ok(hub.read("main", "docs/shots/home-light.png")); assert.equal(hub.read("main", "README.md").toString(), files["README.md"]);
});
test("a new system is only written down once every picture is from it", async () => {
  const before = hub.refs.get("main");
  assert.match(await go([entry("home-light.png")], { "home-light.png": png("new light") }, {}, true, broken), /^Nothing was saved, because 1 could not be taken/);
  assert.equal(hub.refs.get("main"), before, "a commit with every push would help nobody");
  assert.equal(hub.read("main", "docs/shots/torinao.json").toString(), "{}");
});
test("without a report, the message says where to look", async () => {
  await assert.rejects(go(null), /handed over no pictures\. Open that job/);
});
test("a report that lies is refused before anything is written", async () => {
  const bad = async (entries, pictures, message, failures = []) => { await rm(join(folder, "r"), { recursive: true, force: true }); await saveReport(join(folder, "r"), { takenOn, moved: false, entries, failures }, new Map(Object.entries(pictures))); await assert.rejects(publish({ github, server: "", sha: hub.refs.get("main"), report: join(folder, "r"), configPath: "shots.yml", branch: "main" }), message); };
  await bad([entry("../../src/app.js")], {}, /not in shots.yml/);
  await bad([entry("home-light.png", "same", 0)], {}, /not in shots.yml/, [{ file: "../x", message: "" }]);
  await bad([entry("home-light.png", "same", 0)], {}, /not in shots.yml/, [{ file: "home-light.png", message: "" }]);
  await bad([entry("evil.png")], { "evil.png": png("") }, /not in shots.yml/);
  await bad([entry("home-light.png")], { "home-light.png": Buffer.from("<script>") }, /not a picture/);
  await bad([entry("home-light.png")], {}, /missing/);
  await bad([entry("home-light.png", "<b>")], {}, /wrong result/);
  hub.close(); assert.ok(!hub.log.some(line => !line.startsWith("GET")));
});
test("a report cannot point at another file through a link", { skip: process.platform === "win32" && "making a link needs extra rights there" }, async () => {
  await saveReport(join(folder, "r"), { takenOn, moved: false, entries: both }, new Map());
  await writeFile(join(folder, "secret"), "token"); await unlink(join(folder, "r/pictures/home-light.png")).catch(() => {}); await symlink(join(folder, "secret"), join(folder, "r/pictures/home-light.png"));
  await saveReport(join(folder, "r"), { takenOn, moved: false, entries: both }, new Map());
  await assert.rejects(publish({ github, server: "", sha: hub.refs.get("main"), report: join(folder, "r"), configPath: "shots.yml", branch: "main" }), /not a picture/);
  hub.close(); assert.ok(!hub.log.some(line => !line.startsWith("GET")));
});
test("shots.yml cannot point outside the repository", async () => {
  hub.seed("main", { ...files, "shots.yml": "out: ../../elsewhere\n" + yml });
  await assert.rejects(go(both, { "home-light.png": png("x") }), /outside the repository/);
});
