import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { chromium, type Browser } from "playwright";

export const launch = (): Promise<Browser> => chromium.launch({ channel: process.env.TORINAO_CHANNEL || undefined });

// Playwright keeps its browsers apart from the package, so the first run has to download one.
export async function ensureBrowser(say: (text: string) => void) {
  if (process.env.TORINAO_CHANNEL || existsSync(chromium.executablePath())) return;
  say("Downloading the browser torinao uses. This happens once.");
  const cli = join(dirname(createRequire(import.meta.url).resolve("playwright/package.json")), "cli.js");
  const code = await new Promise<number | null>(resolve => spawn(process.execPath, [cli, "install", "chromium"], { stdio: "inherit" }).on("close", resolve).on("error", () => resolve(1)));
  if (code !== 0) throw new Error("The browser could not be downloaded. Try: npx playwright install chromium");
}
