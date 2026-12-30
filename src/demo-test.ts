import { resolve } from "node:path";
import type { BrowserContext, Page } from "playwright";
import { launch, sayYes } from "./browser.js";
import { variants, type Shot, type Step } from "./config.js";
import { serveDemo } from "./demo.js";
import { explain, find, isSelector, meant, nameOf } from "./record.js";

// missed: what the app asked for that was not recorded. outside: other sites it cannot do without.
export type Tested = { steps: number; missed: string[]; outside: string[]; unsure: string[] };
export class DemoBroken extends Error {}

const PICKED = /^(color|range|date|time|month|week|datetime-local)$/;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Things appear when the app is ready, so this looks again until they do.
async function wait<T>(look: () => Promise<T>, seconds: number): Promise<T> {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    try { return await look(); } catch (error) { if (Date.now() > end) throw error; }
    await pause(100);
  }
}

export async function act(step: Step, page: () => Page, root: string, strict: boolean, note: (text: string) => void): Promise<void> {
  const limit = { timeout: 10_000 };
  if (step.kind === "wait") {
    if (typeof step.for === "number") return void await pause(step.for);
    return void await wait(() => find(page(), step.for as string), 20).catch(() => { throw new Error(`waited 20 seconds, but "${step.for}" did not appear.`); });
  }
  if (step.kind === "press") return page().keyboard.press(step.key);
  if (step.kind === "upload") {
    const field = isSelector(step.target) ? page().locator(step.target).first() : page().getByLabel(step.target).and(page().locator("input[type=file]")).or(page().locator("input[type=file]")).first();
    return field.setInputFiles(resolve(root, step.file), limit).catch((error: Error) => { throw new Error(/ENOENT/.test(error.message) ? `could not find the file ${step.file}.` : "could not find the file field."); });
  }
  const item = await wait(() => meant(page(), step.target, step.kind === "type" || step.kind === "choose", strict, note), 10);
  if (step.kind === "click") return item.click(limit);
  if (step.kind === "hover") return item.hover(limit);
  if (step.kind === "scroll") return item.scrollIntoViewIfNeeded(limit);
  if (step.kind === "choose") return void await item.selectOption({ label: step.option }, limit).catch(() => { throw new Error(`there is no option "${step.option}".`); });
  if (!step.text || await item.evaluate((el, picked) => el instanceof HTMLInputElement && new RegExp(picked).test(el.type), PICKED.source)) return item.fill(step.text, limit);
  await item.click(limit);
  if (await item.evaluate(el => ((el as HTMLInputElement).value ?? el.textContent ?? "") !== "")) await page().keyboard.press("ControlOrMeta+a");
  await page().keyboard.type(step.text);
}

// Uses the finished demo the way it was recorded, in a new browser. With online off, everything outside the demo is out of reach.
async function use(context: BrowserContext, address: string, shot: Shot, root: string, online: boolean): Promise<Tested> {
  const origin = new URL(address).origin, missed = new Set<string>(), outside = new Set<string>(), errors = new Set<string>(), unsure = new Set<string>();
  const ours = (url: string) => url === origin || url.startsWith(`${origin}/`);
  await context.route(url => /^(https?|wss?):$/.test(url.protocol) && !ours(url.href), route => { outside.add(new URL(route.request().url()).host); return online ? route.continue() : route.abort(); });
  context.on("console", message => { const what = /^Torinao demo: (.+) was not recorded\.$/.exec(message.text())?.[1]; if (what) missed.add(what); });
  context.on("weberror", error => { errors.add(error.error().message.split("\n")[0].slice(0, 200)); });
  context.on("dialog", sayYes);
  // The demo's own label is not part of the app.
  await context.addInitScript(() => { const sheet = new CSSStyleSheet(); sheet.replaceSync("torinao-demo{display:none!important}"); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; });
  const first = await context.newPage();
  // The app may open one of its own pages in a new tab.
  const page = () => context.pages().filter(page => ours(page.url())).at(-1) ?? first;
  const why = () => [
    ...[...unsure].slice(0, 3).map(item => `Perhaps this is why: ${item}`),
    ...(missed.size ? [`The app asked for something that was not recorded: ${[...missed].slice(0, 5).join(", ")}.`] : []),
    ...(errors.size ? [`The page reported: ${[...errors].slice(0, 3).join(" / ")}`] : []),
  ].map(line => `\n  ${line}`).join("");
  await first.goto(address, { waitUntil: "load", timeout: 45_000 });
  for (const end = Date.now() + 10_000; !await first.evaluate(() => Boolean(document.body?.innerText.trim()) || [...document.querySelectorAll("canvas,img,svg,video,input")].some(el => el.getClientRects().length)).catch(() => false);) {
    if (Date.now() > end) throw new DemoBroken(`its first page stays empty.${why()}`);
    await pause(100);
  }
  const steps = shot.steps ?? [];
  for (const [index, step] of steps.entries()) {
    try { await act(step, page, root, shot.strict, text => unsure.add(`step ${index + 1} (${nameOf(step)}) ${text}`)); }
    catch (error) { throw new DemoBroken(`step ${index + 1} (${nameOf(step)}): ${(await explain(page(), error as Error, shot.redact.length > 0)).split("\nCall log")[0]}${why()}`); }
    await pause(400);
  }
  return { steps: steps.length, missed: [...missed], outside: online ? [...outside] : [], unsure: [...unsure] };
}

export async function testDemo(folder: string, base: string, shot: Shot, root: string): Promise<Tested> {
  // The browser comes first: if it does not start, no server is left that keeps the command from ending.
  const browser = await launch(), site = await serveDemo(folder, base).catch(async error => { await browser.close(); throw error; });
  const { size, device, theme } = variants(shot)[0];
  const run = async (online: boolean) => {
    const context = await browser.newContext({ viewport: size, hasTouch: device === "phone", colorScheme: theme, locale: "en-US" }), others: string[] = [];
    context.on("request", request => { const url = new URL(request.url()); if (/^https?:$/.test(url.protocol) && url.origin !== new URL(site.url).origin) others.push(url.host); });
    try { return { result: await use(context, site.url, shot, root, online), others }; } catch (error) { return { error: error as Error, others }; } finally { await context.close(); }
  };
  try {
    const closed = await run(false);
    if (closed.result) return closed.result;
    // It may need a script or a style from another site, which visitors do have.
    if (closed.others.length) { const open = await run(true); if (open.result) return open.result; throw open.error; }
    throw closed.error;
  } finally { await browser.close(); site.close(); }
}
