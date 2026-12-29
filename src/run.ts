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

export type Result = { file: string; steady: boolean; unredacted: string[]; unanswered: string[]; unsure: string[] } & Change;

export type Failure = { shot: string; file: string; message: string };
// Some pictures could not be taken. The others were, and are in results.
export class ShotsFailed extends Error {
  // saved is false when the others were kept back as well, because old pictures from another system have to be replaced together.
  constructor(readonly failures: Failure[], readonly results: Result[], readonly saved = true) {
    // Light and dark usually fail for the same reason, which is said once.
    const same = new Map<string, Failure[]>();
    for (const failure of failures) { const key = `${failure.shot}\n${failure.message}`; same.set(key, [...same.get(key) ?? [], failure]); }
    super([...same.values()].map(list => `Shot "${list[0].shot}" (${list.map(({ file }) => file).join(", ")}): ${list[0].message}`).join("\n"));
  }
}

// root is the folder shots.yml is in. With write off, the project is not changed. With report set,
// the new pictures and a summary go to that folder instead. With only, just the shot of that name is taken.
// A shot that fails does not stop the others. Afterwards all failures are thrown together, as ShotsFailed.
// Nothing is written before the last shot is taken, so stopping halfway leaves every file as it was.
export async function run(config: Config, root: string, { write = true, report = "", only = "", onResult = (_: Result) => {}, onFail = (_: Failure) => {}, onReuse = () => {}, onMoved = (_before: TakenOn, _now: TakenOn) => {} } = {}): Promise<Result[]> {
  const app = await startApp(config.start, config.url, root);
  if (app.reused && config.start) onReuse();
  let stopped = false; const interrupted = () => { stopped = true; void app.stop().finally(() => process.exit(130)); };
  process.once("SIGINT", interrupted); process.once("SIGTERM", interrupted);
  let saved = true; const results: Result[] = [], failures: Failure[] = [], shots = only ? config.shots.filter(shot => shot.name === only) : config.shots, fresh = new Map<string, Buffer>();
  try {
    const browser = await launch();
    try {
      const folder = resolve(root, config.out), now = current(browser.version()), before = await readTakenOn(folder);
      const moved = differs(before, now);
      if (moved) onMoved(before!, now);
      let signingIn: Promise<SignedIn> | undefined;
      taking: for (const shot of shots) for (const variant of variants(shot)) {
        const file = join(config.out, variant.file).split(sep).join("/"), path = resolve(root, file);
        let taken: Awaited<ReturnType<typeof capture>>;
        try { taken = await capture(browser, config, shot, variant, root, shot.login ? await (signingIn ??= signIn(browser, config)) : undefined); }
        catch (error) {
          if (stopped) throw error;
          const failure = { shot: shot.name, file: variant.file, message: (error as Error).message };
          failures.push(failure);
          onFail(failure);
          // Without a browser, none of the others can be taken either.
          if (!browser.isConnected()) break taking;
          continue;
        }
        const { data, steady, unredacted, unanswered, unsure = [] } = taken;
        const old = await readFile(path).catch(() => null);
        let change: Change;
        if (!shot.steps || !old || old.equals(data)) change = compare(old, data, config.tolerance);
        else {
          const share = await compareFilms(browser, old, data, shot.format);
          change = share === null ? { changed: true, share: 1, reason: "size" } : { changed: share > config.tolerance, share, reason: share > config.tolerance ? "pixels" : "same" };
        }
        // On a new system every picture is replaced, so the set never mixes two of them.
        if ((write || report) && (change.changed || moved)) fresh.set(variant.file, data);
        const result = { file, steady, unredacted, unanswered, unsure, ...change };
        results.push(result); onResult(result);
      }
      saved = !(moved && failures.length);
      if (write && saved) {
        for (const [name, data] of fresh) {
          const path = join(folder, name);
          await mkdir(dirname(path), { recursive: true });
          await writeFile(`${path}.tmp`, data);
          await rename(`${path}.tmp`, path);
        }
        // Old pictures from another system are still there after a run of only one shot.
        if (results.length && (moved ? shots.length === config.shots.length : !before)) await writeTakenOn(folder, now);
      }
      if (report) await saveReport(report, { takenOn: now, moved, entries: results.map(({ file, reason, share, steady }) => ({ file: basename(file), reason, share, steady })), failures: failures.map(({ file, message }) => ({ file, message })) }, fresh);
    } finally { await browser.close(); }
  } finally {
    process.off("SIGINT", interrupted); process.off("SIGTERM", interrupted);
    await app.stop();
  }
  if (failures.length) throw new ShotsFailed(failures, results, saved);
  return results;
}
