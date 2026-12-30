#!/usr/bin/env node
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ensureBrowser, INSTALL } from "./browser.js";
import { cleanFiles } from "./again.js";
import { makeBoth } from "./both.js";
import { setupCompare } from "./both-setup.js";
import { testBoth } from "./both-test.js";
import { ConfigError, fileNames, loadConfig, type Shot } from "./config.js";
import { makeDemo, serveDemo } from "./demo.js";
import { DemoBroken, testDemo } from "./demo-test.js";
import { init } from "./init.js";
import { makeMp4 } from "./mp4.js";
import { didYouMean } from "./near.js";
import { pages } from "./pages.js";
import { updateReadme } from "./readme.js";
import { recordingChrome } from "./window.js";
import { recordShot } from "./record-command.js";
import { run, ShotsFailed, type Result } from "./run.js";

const HELP = `torinao: your README screenshots, always up to date.

  torinao init       Set up this project: finds your app, writes shots.yml and the GitHub Action
  torinao record <name>
                     Film your own use of the app: sign in, click around, stop. Works without a login afterwards
  torinao demo [name]
                     Turn that recording into a live demo of your app that needs no server
  torinao compare [name]
                     Put the old and the new version of your app next to each other, to click through without a server
  torinao mp4 <name>
                     Turn a finished film into an MP4, for X and other places that want one
  torinao clean [name]
                     Take secrets out of recordings again, after an update of torinao that finds more
  torinao            Take the pictures in shots.yml and save the ones that changed
  torinao check      Save nothing. Exit with 1 if a picture is out of date
  torinao run <name>, torinao check <name>
                     The same for only one of them

  -c, --config <file>   Use another file instead of shots.yml
  --report <folder>     Put new pictures in this folder and change nothing else (used by the GitHub Action)
  -h, --help            Show this help
  -v, --version         Show the version

For init:
  --start <command>     How to start your app, if torinao guesses wrong
  --url <address>       Where it answers
  --no-action           Leave out the GitHub Action

For record:
  --from <address>      Record on your live site instead of the app on this computer

For demo:
  --build <folder>      Your built app, if torinao does not find it
  --out <folder>        Where to put the demo (default: demo-site)
  --pages               Also set up GitHub Pages, so that the demo is online and made again on every push
  --at <path>           Where it will be on the site, such as /my-project/
  --no-test             Do not try the demo after making it

For compare:
  --pr                  Set up GitHub, so that every pull request shows both versions
  --before <folder>     The built old version
  --build <folder>      The built new version, if torinao does not find it
  --out <file>          Where to put the page (default: before-after.html)
  --no-test             Do not try the page after making it`;

const COMMANDS = ["init", "record", "demo", "compare", "mp4", "clean", "run", "check"];
// Light and dark have the same steps, so a note about one is given once.
const said = new Set<string>();
const reasons = { same: "same", new: "new", size: "changed", pixels: "changed" };
function line(result: Result) {
  const share = result.reason === "pixels" ? `  ${(result.share * 100).toFixed(2)}% different` : "";
  return `  ${reasons[result.reason].padEnd(15)} ${result.file}${share}${result.steady ? "" : "  (never stopped moving; try hide)"}${result.unredacted.map(item => `\n  WARNING: redact "${item}" matched nothing, so nothing was covered`).join("")}${result.unanswered.slice(0, 5).map(item => `\n  Note: ${item} is not among the saved answers. If something is missing, record again`).join("")}${result.unsure.filter(item => !said.has(item) && said.add(item)).map(item => `\n  Note: ${item}`).join("")}`;
}

// Uses the demo once the way it was recorded. When it will be published, that has to work.
async function tryDemo(folder: string, base: string, shot: Shot, must: boolean) {
  const say = (text: string) => console.log(`  ${text}`);
  try {
    await ensureBrowser(say);
    say("Trying the demo with everything else switched off.");
    const { steps, missed, outside, unsure } = await testDemo(folder, base, shot, process.cwd());
    say(`It works${steps ? `: ${steps} of ${steps} steps, without a server` : ". The recording has no steps to try"}.`);
    if (outside.length) say(`It still loads something from ${[...new Set(outside)].join(", ")}, and does not work without that.`);
    for (const item of unsure) say(`Note: ${item}`);
    if (missed.length) say(`Not recorded, but asked for: ${missed.slice(0, 5).join(", ")}${missed.length > 5 ? ` and ${missed.length - 5} more` : ""}. If something is missing in the demo, record again.`);
    console.log();
  } catch (error) {
    if (error instanceof DemoBroken) throw new ConfigError(`The demo does not work yet, so nothing was changed: ${error.message}\n\nChange that step in shots.yml, or record again. ${base === "/" ? "" : `If the app shows a "not found" page, tell its router that it lives at ${base}: basename in React Router, createWebHistory("${base}") in Vue. An app with links such as /about written by hand works only at the top of an address, for example on Netlify, Cloudflare Pages or your own domain. `}To make the demo anyway, add --no-test.`);
    if (must) throw error;
    say(`The demo could not be tried here: ${(error as Error).message.split("\n")[0]}\n`);
  }
}

async function main() {
  const options = { build: { type: "string" }, out: { type: "string" }, before: { type: "string" }, pr: { type: "boolean" }, from: { type: "string" }, start: { type: "string" }, url: { type: "string" }, "no-action": { type: "boolean" }, pages: { type: "boolean" }, at: { type: "string" }, "no-test": { type: "boolean" }, config: { type: "string", short: "c", default: "shots.yml" }, report: { type: "string" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" } } as const;
  const { values, positionals } = (() => {
    try { return parseArgs({ allowPositionals: true, options }); } catch (error) {
      const unknown = /^Unknown option '(-[^']*)'/.exec((error as Error).message)?.[1]; if (!unknown) throw error;
      throw new ConfigError(`Unknown option ${unknown}.${didYouMean(unknown, Object.keys(options).map(name => `--${name}`))} All of them: torinao --help`);
    }
  })();
  if (values.version) return console.log(createRequire(import.meta.url)("../package.json").version);
  if (values.help) return console.log(HELP);
  const command = positionals[0] ?? "run";
  if (COMMANDS.includes(command) && command !== "init" && positionals.length > 2) throw new ConfigError(`One name is enough: torinao ${command} ${positionals[1]}`);
  if (command === "init" && positionals.length > 1) throw new ConfigError("init takes no name. Run it in your project's folder: torinao init");
  const path = resolve(values.config), check = command === "check", report = values.report === undefined ? "" : resolve(values.report), write = !check && !report;
  if (!COMMANDS.includes(command)) {
    const meant = didYouMean(command, COMMANDS), shot = meant ? undefined : (await loadConfig(path).catch(() => null))?.shots.find(({ name }) => name === command);
    throw new ConfigError(`Unknown command "${command}".${shot ? ` To take only that picture: torinao run ${command}` : meant ? `${meant} All of them: torinao --help` : `\n\n${HELP}`}`);
  }
  process.chdir(dirname(path));
  const say = (text: string) => console.log(`  ${text}`);
  if (command === "init") {
    await init(process.cwd(), { start: values.start, url: values.url, action: !values["no-action"] }, say, () => ensureBrowser(say));
    console.log("\nTaking the first pictures:");
  }
  if (command === "record") {
    if (!positionals[1]) throw new ConfigError("Give the film a name, such as: torinao record workspace");
    if (process.platform === "win32") recordingChrome();
    await recordShot(dirname(path), path, positionals[1], { from: values.from, say, ready: () => ensureBrowser(say, { window: true }) });
    console.log("\nFilming it now:");
  }
  const config = await loadConfig(path);
  if (command === "demo") {
    const recorded = config.shots.filter(shot => shot.answers).map(({ name }) => name), name = positionals[1] ?? recorded[0];
    if (!name) throw new ConfigError("Record your app first, for example: torinao record workspace");
    if (!positionals[1] && recorded.length > 1) throw new ConfigError(`Which recording? For example: torinao demo ${name}\nThere are: ${recorded.join(", ")}`);
    if (values.at !== undefined && !/^\/([\w.~%-]+\/)*$/.test(values.at)) throw new ConfigError("--at is a path with a / on both ends, such as /my-project/.");
    const online = values.pages ? await pages(dirname(path), path, config, config.shots.find(shot => shot.name === name) ?? config.shots[0], { build: values.build, test: !values["no-test"] }) : null;
    const { folder, base } = await makeDemo(dirname(path), config, name, { build: values.build, out: values.out ?? "demo-site", at: values.at, say, check: values["no-test"] ? undefined : (folder, base, shot) => tryDemo(folder, base, shot, values.at !== undefined) });
    await online?.write(say);
    // On GitHub and in scripts nobody is there to look at it.
    if (process.env.CI || !process.stdout.isTTY) return;
    const { url } = await serveDemo(folder, base);
    return console.log(`\nTry it at ${url}\nPress Ctrl+C to stop.${online ? "" : " To put it online, upload that folder to any host for static sites, or use --pages for GitHub Pages."}\nIf you do not want it in git, add ${values.out ?? "demo-site"} to .gitignore.`);
  }
  if (command === "compare") {
    const recorded = config.shots.filter(shot => shot.answers).map(({ name }) => name), name = positionals[1] ?? recorded[0], shot = config.shots.find(shot => shot.name === name);
    if (!name) throw new ConfigError("Record your app first, for example: torinao record workspace");
    if (!positionals[1] && recorded.length > 1) throw new ConfigError(`Which recording? For example: torinao compare ${name}\nThere are: ${recorded.join(", ")}`);
    if (!shot?.answers) throw new ConfigError(shot ? `"${name}" has no saved answers, so the app cannot run without its server. Record it: torinao record <a new name>` : `shots.yml has no shot called "${name}".${didYouMean(name, recorded)} Record it first: torinao record ${name}`);
    if (values.pr && values.before) throw new ConfigError("With --pr, GitHub builds the old version itself, so leave out --before.");
    if (!values.pr && !values.before) throw new ConfigError(`Two versions are needed. To show them on every pull request: torinao compare ${name} --pr\nTo make the page here: torinao compare ${name} --before <folder with the built old version>`);
    if (values.pr) return await setupCompare(dirname(path), path, shot, values.build, text => console.log(text));
    const { file, bytes } = await makeBoth(dirname(path), config, name, { before: values.before, after: values.build, out: values.out ?? "before-after.html", say, check: values["no-test"] ? undefined : async html => {
      await ensureBrowser(say);
      say("\n  Trying the new version the way it was recorded, and watching whether the old one follows.");
      const { steps, done, stopped, missed } = await testBoth(html, shot, process.cwd());
      if (stopped && !done && /stays empty/.test(stopped)) throw new ConfigError(`The page does not work yet: ${stopped}\nTo make it anyway, add --no-test.`);
      say(stopped ? `${done} of ${steps} steps work in the new version, then ${stopped}\n  If that was renamed on purpose, change it in shots.yml. The page is made all the same.` : `It works: ${steps} of ${steps} steps, without a server.`);
      for (const item of missed.slice(0, 5)) say(`In the old version, ${item}.`);
    } });
    return console.log(`\nMade ${values.out ?? basename(file)} (${bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`}). Open it in a browser. Everything in it can be read by whoever has the file.`);
  }
  if (command === "clean") return await cleanFiles(dirname(path), config, positionals[1], say);
  if (command === "mp4") {
    const films = config.shots.filter(shot => shot.steps).map(({ name }) => name), name = positionals[1] ?? (films.length === 1 ? films[0] : undefined);
    if (!name) throw new ConfigError(films.length ? `Which film? For example: torinao mp4 ${films[0]}\nThere are: ${films.join(", ")}` : "shots.yml has no film yet. Record one with: torinao record demo");
    return await makeMp4(config, dirname(path), name, say, () => ensureBrowser(say));
  }
  // After recording, only the new film is made.
  const only = positionals[1], names = config.shots.map(({ name }) => name);
  if (only && !names.includes(only)) throw new ConfigError(`shots.yml has no shot called "${only}".${didYouMean(only, names) || ` There are: ${names.join(", ")}`}`);
  await ensureBrowser(say);
  let failed: ShotsFailed | undefined;
  const results = await run(config, dirname(path), {
    write, report, only,
    onFail: ({ file }) => console.log(`  ${"failed".padEnd(15)} ${file}`),
    onResult: result => console.log(line(result)),
    onMoved: (before, now) => console.log(`  These pictures were taken on ${before.system}, ${before.browser}. This is ${now.system}, ${now.browser}.\n  Text is drawn differently here, so small changes below may not be real.\n`),
    onReuse: () => console.log(`  Using the app already running at ${config.url}`),
  }).catch((error: Error) => { if (!(error instanceof ShotsFailed)) throw error; failed = error; return error.results; });
  const changed = results.filter(result => result.changed).length;
  // Old pictures from another system are only replaced together.
  const held = failed !== undefined && !failed.saved;
  if (held && write) console.log("\nNothing was saved. The old pictures were taken on another system, so all of them are replaced together once every one can be taken.");
  else if (results.length || !failed) console.log(changed ? `\n${changed} of ${results.length} ${write ? "saved" : "out of date"}.` : failed ? `\nThe other ${results.length} up to date.` : `\nAll ${results.length} up to date.`);
  // A picture that was not taken now and is not there from before cannot be shown.
  const absent = new Set(config.shots.flatMap(fileNames).filter(file => (held || !results.some(result => basename(result.file) === file)) && !existsSync(join(dirname(path), config.out, file))));
  const readme = command === "record" ? null : await updateReadme(config, dirname(path), write, absent);
  if (command === "record" && !failed) console.log(`\nLook at ${config.out}. To show the film in your README, add this and run torinao:\n\n  <!-- torinao:${positionals[1]} -->\n  <!-- /torinao -->`);
  for (const name of readme?.unknown ?? []) console.log(`${config.readme} asks for "${name}", but shots.yml has no shot with that name.${didYouMean(name, names)}`);
  if (readme?.changed) console.log(`${config.readme} ${write ? "updated" : "is out of date"}.`);
  if (readme && !readme.used.length && write) console.log(`\nTo show a picture in ${config.readme}, add this where you want it, then run torinao again:\n\n  <!-- torinao:${only ?? config.shots[0].name} -->\n  <!-- /torinao -->`);
  if (failed) {
    console.error(`\n${failed.failures.length} could not be taken:\n\n${failed.message}\n${command === "record" ? `\nThe recording is saved. Change that step in shots.yml, then: torinao run ${only}` : ""}`.trimEnd());
    process.exitCode = 2; return;
  }
  if (command === "init") console.log("\nDone. Review your README and the generated files before committing. Edit shots.yml to add pages or a film.");
  if (check && (changed || readme?.changed)) process.exitCode = 1;
}

main().catch((error: Error) => {
  const missing = /Executable doesn't exist/.test(error.message);
  console.error(missing ? `The browser is not installed yet. Run: ${INSTALL}` : error.message);
  process.exitCode = 2;
});
