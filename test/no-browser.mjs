import { register } from "node:module";
// Stands in for the browser, so that the commands can be tested without one. A shot whose page is /broken fails.
register("data:text/javascript," + encodeURIComponent(`export async function load(url, context, next) {
  const own = {
    "/dist/browser.js": 'export const INSTALL = ""; export const launch = async () => ({ version: () => "1", isConnected: () => true, close: async () => {} }); export const ensureBrowser = async say => say("browser asked for");',
    "/dist/capture.js": 'export const capture = async (browser, config, shot) => { if (shot.page === "/broken") throw new Error("step 2 (click: Send): could not find it."); return { data: Buffer.from("png " + shot.name), steady: true, unredacted: [], unanswered: [] }; };',
  };
  const file = Object.keys(own).find(name => new URL(url).pathname.endsWith(name));
  return file ? { format: "module", shortCircuit: true, source: own[file] } : next(url, context);
}`));
