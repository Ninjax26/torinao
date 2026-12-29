import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { chromium, type Browser, type Dialog } from "playwright";

const playwright = createRequire(import.meta.url).resolve("playwright/package.json");
// Each version of Playwright needs its own browser, and plain "npx playwright" may fetch another version.
export const INSTALL = `npx playwright@${createRequire(import.meta.url)(playwright).version} install chromium`;

export const launch = (): Promise<Browser> => chromium.launch({ channel: process.env.TORINAO_CHANNEL || undefined });

// The browser's own questions, such as "Are you sure?", are answered with yes. Without this, Playwright answers no.
export const sayYes = (dialog: Dialog) => void dialog.accept(dialog.type() === "prompt" ? dialog.defaultValue() : undefined).catch(() => {});

// Playwright keeps its browsers apart from the package, so the first run has to download one.
// Pictures and films also work with only the part of it that has no window.
export async function ensureBrowser(say: (text: string) => void, { window = false } = {}) {
  if (process.env.TORINAO_CHANNEL || existsSync(chromium.executablePath())) return;
  if (!window && await launch().then(browser => browser.close().then(() => true), () => false)) return;
  say("Downloading the browser torinao uses. This happens once.");
  const cli = join(dirname(playwright), "cli.js");
  const code = await new Promise<number | null>(resolve => spawn(process.execPath, [cli, "install", "chromium"], { stdio: "inherit" }).on("close", resolve).on("error", () => resolve(1)));
  if (code !== 0) throw new Error(`The browser could not be downloaded. Try: ${INSTALL}`);
}
