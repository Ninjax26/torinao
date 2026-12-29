import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { launch } from "../dist/browser.js";
import { capture } from "../dist/capture.js";
import { parseConfig, variants } from "../dist/config.js";
import { pick, Unsure } from "../dist/record.js";

let browser, page;
before(async () => { browser = await launch(); page = await browser.newPage(); });
after(() => browser?.close());
const found = async (html, target, field) => { await page.setContent(html); const { item, fits } = await pick(page, target, field); return [await item.getAttribute("id"), fits]; };

test("a thing with exactly this name comes before one that only contains it", async () => {
  assert.deepEqual(await found("<button id=a>Export settings</button><a href=# id=b>Export</a>", "Export"), ["b", 1]);
  assert.deepEqual(await found("<label>Email me <input id=a type=checkbox></label><label>Email address <input id=b></label><label>Email <input id=c></label>", "Email", true), ["c", 1]);
  assert.deepEqual(await found("<button id=a>Export settings</button>", "Export"), ["a", 1]);
});
test("a name that fits several things is noticed, but one thing is not counted twice", async () => {
  assert.deepEqual(await found("<button id=new>Export</button><button id=old>Export</button>", "Export"), ["new", 2]);
  assert.deepEqual(await found("<a href=# id=a>Export</a><button id=b>Export</button>", "Export"), ["b", 2]);
  assert.deepEqual(await found("<button id=a hidden>Export</button><button id=b>Export</button>", "Export"), ["b", 1]);
  assert.deepEqual((await found("<a href=# id=a><button id=b>Export</button></a>", "Export"))[1], 1);
  assert.deepEqual(await found('<label>Email <input id=a placeholder="Email" aria-label="Email"></label>', "Email", true), ["a", 1]);
  assert.deepEqual(await found("<i class=x id=a>1</i><i class=x id=b>2</i>", ".x"), ["a", 2]);
  assert.deepEqual(await found('<button id=new>Export</button><button id=old data-testid="export">Export</button>', 'css=[data-testid="export"]'), ["old", 1]);
});
test("a film says so, and with strict it is not made", async () => {
  const server = createServer((_, response) => { response.setHeader("content-type", "text/html"); response.end("<button>Export</button><button>Export</button>"); });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const film = more => { const config = parseConfig(`url: http://127.0.0.1:${server.address().port}\nscale: 1\nviewport: 300x200\n${more}shots:\n  - name: a\n    steps:\n      - click: Export\n`); return capture(browser, config, config.shots[0], variants(config.shots[0])[0]); };
  try {
    const { unsure } = await film(""); assert.equal(unsure.length, 1); assert.match(unsure[0], /^step 1 \(click: Export\) fits 2 things on the page, and the first was used/);
    await assert.rejects(film("strict: true\n"), /step 1 \(click: Export\): "Export" fits 2 things on the page\. To be sure, give the right one a data-testid/);
  } finally { server.closeAllConnections(); server.close(); }
  assert.equal(new Unsure("x") instanceof Error, true);
});
test("strict can be set for all films or for one", () => {
  const strict = (top, own) => parseConfig(`url: http://localhost:1\n${top}shots:\n  - name: a\n    steps: [{ click: A }]\n${own}`).shots[0].strict;
  assert.deepEqual([strict("", ""), strict("strict: true\n", ""), strict("strict: true\n", "    strict: false\n"), strict("", "    strict: true\n")], [false, true, false, true]);
  assert.throws(() => strict("strict: 1\n", ""), /true or false/); assert.throws(() => parseConfig("url: http://localhost:1\nshots:\n  - name: a\n    strict: true\n"), /strict needs steps/);
});
