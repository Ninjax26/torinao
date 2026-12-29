import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { launch } from "../dist/browser.js";
import { capture } from "../dist/capture.js";
import { loadConfig, variants } from "../dist/config.js";
import { recordShot } from "../dist/record-command.js";

// An app that uses the browser's own questions before it does something.
const PAGE = `<!doctype html><meta charset="utf-8"><h1>Files</h1><button id="rm">Delete</button><button id="name">Rename</button><p id="out">Nothing yet</p><script>
rm.onclick = async () => { if (!confirm("Sure?")) { out.textContent = "Kept"; return; } out.textContent = await (await fetch("/rm", { method: "POST" })).text(); };
document.getElementById("name").onclick = () => { out.textContent = "Called " + prompt("New name", "Tea"); };</script>`;
let server, root, url;
before(async () => {
  server = createServer((request, response) => { response.setHeader("content-type", request.url === "/rm" ? "text/plain" : "text/html"); response.end(request.url === "/rm" ? "Deleted" : PAGE); });
  await new Promise(done => server.listen(0, "127.0.0.1", done)); url = `http://127.0.0.1:${server.address().port}`; root = await mkdtemp(join(tmpdir(), "torinao-ask-"));
});
after(async () => { server.closeAllConnections(); server.close(); await rm(root, { recursive: true, force: true }); });

test("the person answers the browser's questions while recording, and films answer yes", { timeout: 120_000 }, async () => {
  const path = join(root, "shots.yml"), said = []; await writeFile(path, `url: ${url}\nscale: 1\nviewport: 500x300\nshots:\n  - name: home\n`);
  await recordShot(root, path, "files", { say: text => said.push(text), person: {
    signIn: async port => { const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`); await browser.close(); },
    use: async session => {
      const { page } = session, answers = [["yes"], ["no"], ["yes", "Coffee"]];
      page.on("dialog", async dialog => { const [say, text] = answers.shift(); await new Promise(done => setTimeout(done, 300)); if (say === "yes") await dialog.accept(text); else await dialog.dismiss(); });
      await page.getByRole("button", { name: "Delete" }).click(); await page.getByText("Deleted").waitFor();
      await page.getByRole("button", { name: "Delete" }).click(); await page.getByText("Kept").waitFor();
      await page.getByRole("button", { name: "Rename" }).click(); await page.getByText("Called Coffee").waitFor();
      await page.waitForTimeout(300); session.stop();
    } } });
  assert.match(await readFile(join(root, ".torinao/files.json"), "utf8"), /Deleted/);
  assert.ok(said.some(text => /Cancel/.test(text)), said.join("\n")); assert.ok(said.some(text => /typed/.test(text)), said.join("\n"));
  const config = await loadConfig(path), shot = { ...config.shots[1], steps: [{ kind: "click", target: "Delete" }, { kind: "wait", for: "Deleted" }, { kind: "click", target: "Rename" }, { kind: "wait", for: "Called Tea" }] }, browser = await launch();
  try { await capture(browser, config, shot, variants(shot)[0], root); } finally { await browser.close(); }
});
