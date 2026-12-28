import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import { launch } from "./browser.js";
import { capture } from "./capture.js";
import { compare, type Change } from "./compare.js";
import { variants, type Config } from "./config.js";
import { compareFilms } from "./film.js";
import { signIn, type SignedIn } from "./login.js";
import { saveReport } from "./report.js";
import { startApp } from "./server.js";
import { current, differs, readTakenOn, writeTakenOn, type TakenOn } from "./taken-on.js";

export type Result = { file: string; steady: boolean; unredacted: string[]; unanswered: string[] } & Change;

// root is the folder shots.yml is in. With write off, the project is not changed. With report set,
// the new pictures and a summary go to that folder instead.
export async function run(config: Config, root: string, { write = true, report = "", onResult = (_: Result) => {}, onReuse = () => {}, onMoved = (_before: TakenOn, _now: TakenOn) => {} } = {}): Promise<Result[]> {
  const app = await startApp(config.start, config.url, root);
  if (app.reused && config.start) onReuse();
  const interrupted = () => { void app.stop().finally(() => process.exit(130)); };
  process.once("SIGINT", interrupted); process.once("SIGTERM", interrupted);
  const results: Result[] = [], fresh = new Map<string, Buffer>();
  try {
    const browser = await launch();
    try {
      const folder = resolve(root, config.out), now = current(browser.version()), before = await readTakenOn(folder);
      const moved = differs(before, now);
      if (moved) onMoved(before!, now);
      let signedIn: SignedIn | undefined;
      for (const shot of config.shots) for (const variant of variants(shot)) {
        const file = join(config.out, variant.file).split(sep).join("/"), path = resolve(root, file);
        if (shot.login) signedIn ??= await signIn(browser, config);
        const { data, steady, unredacted, unanswered } = await capture(browser, config, shot, variant, root, shot.login ? signedIn : undefined)
          .catch((error: Error) => { throw new Error(`Shot "${shot.name}" (${variant.file}): ${error.message}`); });
        const old = await readFile(path).catch(() => null);
        let change: Change;
        if (!shot.steps || !old || old.equals(data)) change = compare(old, data, config.tolerance);
        else {
          const share = await compareFilms(browser, old, data, shot.format);
          change = share === null ? { changed: true, share: 1, reason: "size" } : { changed: share > config.tolerance, share, reason: share > config.tolerance ? "pixels" : "same" };
        }
        // On a new system every picture is replaced, so the set never mixes two of them.
        if (write && (change.changed || moved)) {
          await mkdir(dirname(path), { recursive: true });
          await writeFile(`${path}.tmp`, data);
          await rename(`${path}.tmp`, path);
        }
        if (report && (change.changed || moved)) fresh.set(variant.file, data);
        const result = { file, steady, unredacted, unanswered, ...change };
        results.push(result); onResult(result);
      }
      if (write && (moved || !before)) await writeTakenOn(folder, now);
      if (report) await saveReport(report, { takenOn: now, moved, entries: results.map(({ file, reason, share, steady }) => ({ file: basename(file), reason, share, steady })) }, fresh);
    } finally { await browser.close(); }
  } finally {
    process.off("SIGINT", interrupted); process.off("SIGTERM", interrupted);
    await app.stop();
  }
  return results;
}
