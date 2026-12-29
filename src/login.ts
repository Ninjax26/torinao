import type { Browser, Page } from "playwright";
import { sayYes } from "./browser.js";
import { ConfigError, type Config, type Step } from "./config.js";
import { explain, find, NotFound } from "./record.js";

// What the browser holds after signing in. It stays in memory and is never written down.
export type SignedIn = { state: Awaited<ReturnType<import("playwright").BrowserContext["storageState"]>>; session: { name: string; value: string }[] };

// $NAME stands for a value from outside, such as a GitHub secret, so that shots.yml holds no password.
const VALUE = /^\$([A-Z_][A-Z\d_]*)$/i;
export function fillIn(steps: Step[], from: NodeJS.ProcessEnv = process.env): Step[] {
  const missing = new Set<string>(), full = steps.map(step => {
    const name = step.kind === "type" ? VALUE.exec(step.text)?.[1] : undefined;
    if (!name) return step;
    if (!from[name]) missing.add(name);
    return { ...step, text: from[name] ?? "" } as Step;
  });
  if (missing.size) throw new ConfigError(`To sign in, torinao needs ${[...missing].join(" and ")}. Here: put ${[...missing].map(name => `${name}=...`).join(" ")} in front of the command. On GitHub: add ${missing.size > 1 ? "them" : "it"} as a secret and pass it to the torinao step under env.`);
  return full;
}

async function soon(page: Page, target: string, field: boolean) {
  for (const end = Date.now() + 15_000; ;) {
    try { return await find(page, target, field); } catch (error) { if (Date.now() > end) throw error; await page.waitForTimeout(200); }
  }
}

// Signs in once, before anything is filmed, on a page whose clock and network are untouched.
export async function signIn(browser: Browser, config: Config): Promise<SignedIn> {
  const { page: path, steps } = config.login!, ready = fillIn(steps), context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
  try {
    const page = await context.newPage();
    page.on("dialog", sayYes);
    await page.goto(new URL(path, config.url).href, { waitUntil: "load", timeout: 45_000 });
    for (const [i, step] of ready.entries()) {
      try {
        if (step.kind === "click") await (await soon(page, step.target, false)).click({ timeout: 10_000 });
        else if (step.kind === "type") await (await soon(page, step.target, true)).fill(step.text, { timeout: 10_000 });
        else if (step.kind === "choose") await (await soon(page, step.target, true)).selectOption({ label: step.option }, { timeout: 10_000 });
        else if (step.kind === "press") await page.keyboard.press(step.key);
        else if (step.kind === "wait") await (typeof step.for === "number" ? page.waitForTimeout(step.for) : page.getByText(step.for).first().waitFor({ timeout: 30_000 }));
      } catch (error) {
        // Playwright's own message repeats what was typed, which may be the password.
        const reason = error instanceof NotFound ? await explain(page, error, config.shots.some(({ redact }) => redact.length > 0)) : error instanceof Error && /^(could not find|")/.test(error.message) ? error.message : step.kind === "wait" ? `"${step.for}" did not appear.` : "it did not work.";
        throw new Error(`Signing in, step ${i + 1} (${step.kind}${"target" in step ? `: ${step.target}` : ""}): ${reason}`);
      }
    }
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
    const asks = page.locator("input[type=password]:visible");
    for (const end = Date.now() + 5000; await asks.count().catch(() => 0);) {
      if (Date.now() > end) throw new Error("Signing in did not work: the page still asks for a password. Check the steps under login, and the account.");
      await page.waitForTimeout(200);
    }
    const session = new URL(page.url()).origin === new URL(config.url).origin ? await page.evaluate(() => Object.entries(sessionStorage).map(([name, value]) => ({ name, value: String(value) }))) : [];
    return { state: await context.storageState({ indexedDB: true }), session };
  } finally { await context.close(); }
}
