#!/usr/bin/env node
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ensureBrowser } from "./browser.js";
import { ConfigError, loadConfig } from "./config.js";
import { init } from "./init.js";
import { updateReadme } from "./readme.js";
import { recordShot } from "./record-command.js";
import { run, type Result } from "./run.js";

const HELP = `torinao: your README screenshots, always up to date.

  torinao init       Set up this project: finds your app, writes shots.yml and the GitHub Action
  torinao record <name>
                     Film your own use of the app: sign in, click around, stop. Works without a login afterwards
  torinao            Take the pictures in shots.yml and save the ones that changed
  torinao check      Save nothing. Exit with 1 if a picture is out of date

  -c, --config <file>   Use another file instead of shots.yml
  --report <folder>     Put new pictures in this folder and change nothing else (used by the GitHub Action)
  -h, --help            Show this help

For init:
  --start <command>     How to start your app, if torinao guesses wrong
  --url <address>       Where it answers
  --no-action           Leave out the GitHub Action

For record:
  --from <address>      Record on your live site instead of the app on this computer`;

const reasons = { same: "same", new: "new", size: "changed", pixels: "changed" };
function line(result: Result) {
  const share = result.reason === "pixels" ? `  ${(result.share * 100).toFixed(2)}% different` : "";
  return `  ${reasons[result.reason].padEnd(15)} ${result.file}${share}${result.steady ? "" : "  (never stopped moving; try hide)"}${result.unredacted.map(item => `\n  WARNING: redact "${item}" matched nothing, so nothing was covered`).join("")}${result.unanswered.slice(0, 5).map(item => `\n  Note: ${item} is not among the saved answers. If something is missing, record again`).join("")}`;
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { from: { type: "string" }, start: { type: "string" }, url: { type: "string" }, "no-action": { type: "boolean" }, config: { type: "string", short: "c", default: "shots.yml" }, report: { type: "string" }, help: { type: "boolean", short: "h" } } });
  if (values.help) return console.log(HELP);
  const command = positionals[0] ?? "run";
  if (positionals.length > (command === "record" ? 2 : 1) || !["init", "record", "run", "check"].includes(command)) throw new ConfigError(`Unknown command "${positionals.join(" ")}".\n\n${HELP}`);
  const path = resolve(values.config), check = command === "check", report = values.report === undefined ? "" : resolve(values.report), write = !check && !report;
  process.chdir(dirname(path));
  if (command === "init") {
    await ensureBrowser(text => console.log(`  ${text}`));
    await init(process.cwd(), { start: values.start, url: values.url, action: !values["no-action"] }, text => console.log(`  ${text}`));
    console.log("\nTaking the first pictures:");
  }
  if (command === "record") {
    if (!positionals[1]) throw new ConfigError("Give the film a name, such as: torinao record workspace");
    await ensureBrowser(text => console.log(`  ${text}`));
    await recordShot(dirname(path), path, positionals[1], { from: values.from, say: text => console.log(`  ${text}`) });
    console.log("\nFilming it now:");
  }
  const config = await loadConfig(path);
  // After recording, only the new film is made.
  if (command === "record") config.shots = config.shots.filter(shot => shot.name === positionals[1]);
  const results = await run(config, dirname(path), {
    write, report,
    onResult: result => console.log(line(result)),
    onMoved: (before, now) => console.log(`  These pictures were taken on ${before.system}, ${before.browser}. This is ${now.system}, ${now.browser}.\n  Text is drawn differently here, so small changes below may not be real.\n`),
    onReuse: () => console.log(`  Using the app already running at ${config.url}`),
  });
  const changed = results.filter(result => result.changed).length;
  console.log(changed ? `\n${changed} of ${results.length} ${write ? "saved" : "out of date"}.` : `\nAll ${results.length} up to date.`);
  const readme = command === "record" ? null : await updateReadme(config, dirname(path), write);
  if (command === "record") console.log(`\nLook at ${config.out}. To show the film in your README, add this and run torinao:\n\n  <!-- torinao:${positionals[1]} -->\n  <!-- /torinao -->`);
  for (const name of readme?.unknown ?? []) console.log(`${config.readme} asks for "${name}", but shots.yml has no shot with that name.`);
  if (readme?.changed) console.log(`${config.readme} ${write ? "updated" : "is out of date"}.`);
  if (readme && !readme.used.length && write) console.log(`\nTo show a picture in ${config.readme}, add this where you want it, then run torinao again:\n\n  <!-- torinao:${config.shots[0].name} -->\n  <!-- /torinao -->`);
  if (command === "init") console.log("\nDone. Look at README.md, then commit everything. Edit shots.yml to add pages or a film.");
  if (check && (changed || readme?.changed)) process.exitCode = 1;
}

main().catch((error: Error) => {
  const missing = /Executable doesn't exist/.test(error.message);
  console.error(missing ? "The browser is not installed yet. Run: npx playwright install chromium" : error.message);
  process.exitCode = 2;
});
