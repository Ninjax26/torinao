import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Text is drawn differently by each system and browser version, so pictures from two of them never
// match exactly. What they were taken on is kept next to them, to tell that apart from a real change.
export type TakenOn = { system: string; browser: string };
const FILE = "torinao.json";

export const current = (browserVersion: string): TakenOn => ({ system: `${process.platform}-${process.arch}`, browser: `chromium ${browserVersion}` });

export async function readTakenOn(folder: string): Promise<TakenOn | null> {
  try {
    const { system, browser } = JSON.parse(await readFile(join(folder, FILE), "utf8"));
    return typeof system === "string" && typeof browser === "string" ? { system, browser } : null;
  } catch { return null; }
}
export async function writeTakenOn(folder: string, value: TakenOn) {
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, FILE), JSON.stringify(value, null, 2) + "\n");
}
export const differs = (before: TakenOn | null, now: TakenOn) => before !== null && (before.system !== now.system || before.browser !== now.browser);
