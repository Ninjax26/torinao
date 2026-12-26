import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TakenOn } from "./taken-on.js";

// What the job that runs the app hands to the job that can write to the repository. The second job
// does not trust it: only names, numbers and pictures that fit shots.yml are used.
export type Entry = { file: string; reason: "same" | "new" | "size" | "pixels"; share: number; steady: boolean };
export type Report = { takenOn: TakenOn; moved: boolean; entries: Entry[] };
const REASONS = ["same", "new", "size", "pixels"], MOST = 25 * 1024 * 1024;

export async function saveReport(folder: string, report: Report, pictures: Map<string, Buffer>) {
  await mkdir(join(folder, "pictures"), { recursive: true });
  for (const [name, data] of pictures) await writeFile(join(folder, "pictures", name), data);
  await writeFile(join(folder, "report.json"), JSON.stringify(report, null, 2));
}

const looksRight = (name: string, data: Buffer) => name.endsWith(".png") ? data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  : name.endsWith(".gif") ? /^GIF8[79]a$/.test(data.subarray(0, 6).toString("latin1"))
  : name.endsWith(".webp") && data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP";

// allowed holds the file names shots.yml can produce.
export async function readReport(folder: string, allowed: Set<string>): Promise<{ report: Report; pictures: Map<string, Buffer> }> {
  const raw = JSON.parse(await readFile(join(folder, "report.json"), "utf8"));
  const bad = (what: string): never => { throw new Error(`The report from the capture job is not usable: ${what}.`); };
  const { system, browser } = raw.takenOn ?? {};
  if (!/^[a-z0-9]+-[a-z0-9]+$/.test(system) || !/^chromium [\d.]+$/.test(browser)) bad("unknown system");
  if (!Array.isArray(raw.entries) || raw.entries.length > allowed.size) bad("wrong number of pictures");
  const seen = new Set<string>();
  const entries = (raw.entries as Entry[]).map(({ file, reason, share, steady }) => {
    if (typeof file !== "string" || !allowed.has(file) || seen.has(file)) bad("a picture that is not in shots.yml");
    if (!REASONS.includes(reason) || typeof share !== "number" || !(share >= 0 && share <= 1)) bad(`wrong result for ${file}`);
    seen.add(file);
    return { file, reason, share, steady: steady === true };
  });
  const moved = raw.moved === true, pictures = new Map<string, Buffer>();
  for (const { file, reason } of entries) if (moved || reason !== "same") {
    const data = await readFile(join(folder, "pictures", file)).catch(() => bad(`${file} is missing`));
    if (data.length > MOST || !looksRight(file, data)) bad(`${file} is not a picture`);
    pictures.set(file, data);
  }
  return { report: { takenOn: { system, browser }, moved, entries }, pictures };
}
