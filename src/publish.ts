#!/usr/bin/env node
import { appendFile, readFile } from "node:fs/promises";
import { posix } from "node:path";
import { pathToFileURL } from "node:url";
import { fileNames, parseConfig, variants, type Config } from "./config.js";
import { GitHub, GitHubError, type TreeItem } from "./github.js";
import { fill } from "./readme.js";
import { readReport, type Entry } from "./report.js";

// This runs in the job that can write to the repository, so it never starts the app or runs any of
// its code. It reads shots.yml from GitHub itself and takes nothing else from the capture job on trust.
export const PREVIEWS = "torinao-previews";
const MARKER = "<!-- torinao -->", KEEP = 30, FILE = "torinao.json";
export type Input = { github: GitHub; server: string; sha: string; report: string; configPath: string; branch?: string; pull?: number };

const inside = (path: string) => { const clean = posix.normalize(path); if (clean.startsWith("..") || posix.isAbsolute(clean)) throw new Error(`"${path}" is outside the repository.`); return clean; };

export async function publish({ github, server, sha, report: folder, configPath, branch, pull }: Input): Promise<string> {
  const source = await github.text(inside(configPath), sha);
  if (source === null) throw new Error(`Could not find ${configPath} at ${sha.slice(0, 7)}.`);
  const config = parseConfig(source), root = posix.dirname(inside(configPath)), out = inside(posix.join(root, config.out));
  const { report, pictures } = await readReport(folder, new Set(config.shots.flatMap(fileNames)));
  const input = { github, server, sha, config, root, out, pictures, report };
  return pull === undefined ? save(input, branch!) : preview(input, pull);
}
type Work = { github: GitHub; server: string; sha: string; config: Config; root: string; out: string } & Awaited<ReturnType<typeof readReport>>;

// After a push: commits the new pictures and the README.
async function save({ github, sha, config, root, out, pictures, report }: Work, branch: string): Promise<string> {
  const newer = `${branch} has moved on. The next run will update the pictures.`;
  if (await github.head(branch) !== sha) return newer;
  if (report.moved && report.failures.length) return `Nothing was saved, because ${report.failures.length} could not be taken. The old pictures were taken on another system, so all of them are replaced together.`;
  const saved = await github.folder(out, sha), absent = new Set(report.failures.map(({ file }) => file).filter(file => !saved.has(file)));
  const items: TreeItem[] = [], add = async (path: string, data: Buffer) => { items.push({ path, mode: "100644", type: "blob", sha: await github.blob(data) }); };
  for (const [name, data] of pictures) await add(posix.join(out, name), data);
  if (pictures.size && (report.moved || !saved.has(FILE))) await add(posix.join(out, FILE), Buffer.from(JSON.stringify(report.takenOn, null, 2) + "\n"));
  if (config.readme) {
    const path = inside(posix.join(root, config.readme)), text = await github.text(path, sha);
    const next = text === null ? null : fill(text, config, posix.relative(posix.dirname(path), out) || ".", absent).text;
    if (next !== null && next !== text) await add(path, Buffer.from(next));
  }
  const kept = report.failures.length ? ` ${report.failures.length} could not be taken and ${report.failures.length === 1 ? "was" : "were"} left alone.` : "";
  if (!items.length) return kept ? `Nothing to save.${kept}` : "All pictures are up to date.";
  const count = pictures.size, message = count ? `Retake ${count} ${count === 1 ? "picture" : "pictures"}` : "Update pictures in the README";
  const commit = await github.commit(`${message}\n\nTaken by torinao at ${sha.slice(0, 7)}.`, await github.tree(items, await github.treeOf(sha)), [sha]);
  try { await github.move(branch, commit); } catch (error) {
    if (!(error instanceof GitHubError) || ![403, 409, 422].includes(error.status)) throw error;
    if (await github.head(branch) !== sha) return newer;
    throw new Error(`The pictures are ready, but ${branch} does not accept commits from GitHub Actions. Allow it in the branch's rules. (${error.message})`);
  }
  return `${message} on ${branch}.${kept}`;
}

// What went wrong comes from the job that runs the app, so it is shown as plain text and never as a link or a mention.
// Signs are written as numbers for Markdown. GitHub looks for names and links once more after that, but not inside code.
const shown = (text: string) => `<code>${text.replace(/[^\p{L}\p{N} ,"'-]/gu, sign => `&#${sign.codePointAt(0)};`)}</code>`;
const failed = (failures: { file: string; message: string }[]) => {
  const same = new Map<string, string[]>(); for (const { file, message } of failures) same.set(message, [...same.get(message) ?? [], file]);
  return [`**${failures.length} ${failures.length === 1 ? "picture" : "pictures"} could not be taken:**`, "", ...[...same].map(([message, files]) => `- ${files.map(file => `<code>${file}</code>`).join(", ")}<br>${shown(message)}`), "", "Change that step in `shots.yml`, or the page. Until then, nothing is replaced."];
};

const percent = ({ reason, share }: Entry) => reason === "new" ? "new" : reason === "size" ? "changed" : share < .0001 ? "under 0.01%" : `${(share * 100).toFixed(share < .01 ? 2 : 1)}%`;

// On a pull request: shows before and after in a comment. The pictures live on their own branch.
async function preview({ github, server, sha, config, out, pictures, report }: Work, pull: number): Promise<string> {
  const changed = report.entries.filter(entry => entry.reason !== "same");
  if (!changed.length && report.failures.length) {
    await github.comment(pull, MARKER, ["**torinao**", "", ...failed(report.failures), "", `<sub>Taken at ${sha.slice(0, 7)}.</sub>`].join("\n"), "");
    return `${report.failures.length} could not be taken. Said so in a comment on #${pull}.`;
  }
  if (!changed.length) {
    await github.comment(pull, MARKER, null, "**torinao** · All pictures are up to date with this pull request.");
    return "No pictures change in this pull request.";
  }
  const old = await github.folder(out, sha), place = `pr-${pull}/${sha.slice(0, 7)}`, mine: TreeItem[] = [];
  const link = (name: string) => `${server}/${github.repo}/blob/${PREVIEWS}/${place}/${name}?raw=true`;
  const rows: string[] = [];
  for (const entry of changed) {
    const { shot, size } = config.shots.flatMap(shot => variants(shot).map(variant => ({ shot, ...variant }))).find(item => item.file === entry.file)!;
    const cell = (name: string) => `<a href="${link(name)}"><img src="${link(name)}" alt="" width="${size.width < 500 ? 200 : 400}"></a>`;
    const before = entry.reason === "new" ? undefined : old.get(entry.file);
    if (before) mine.push({ path: `${place}/before-${entry.file}`, mode: "100644", type: "blob", sha: before });
    mine.push({ path: `${place}/after-${entry.file}`, mode: "100644", type: "blob", sha: await github.blob(pictures.get(entry.file)!) });
    rows.push(`<tr><td>${before ? cell(`before-${entry.file}`) : "<i>new</i>"}</td><td>${cell(`after-${entry.file}`)}</td></tr>`,
      `<tr><td colspan="2"><code>${shot.name}</code> · ${entry.file} · ${percent(entry)}${entry.steady ? "" : " · never stopped moving, so this may not be a real change"}</td></tr>`);
  }
  await savePreviews(github, pull, mine);
  await github.comment(pull, MARKER, [
    `**torinao** · This pull request changes ${changed.length} of ${report.entries.length + report.failures.length} ${report.entries.length + report.failures.length === 1 ? "picture" : "pictures"}.`,
    ...(report.moved ? ["", "> The current pictures were taken on another system, which draws text differently. Small changes here may not be real. They will all be retaken when this is merged."] : []),
    ...(report.failures.length ? ["", ...failed(report.failures)] : []),
    "", "<table>", "<tr><th>Before</th><th>After</th></tr>", ...rows, "</table>", "",
    `<sub>Taken at ${sha.slice(0, 7)}. The pictures are saved when this is merged.</sub>`,
  ].join("\n"), "");
  return `${changed.length} changed. Shown in a comment on #${pull}.`;
}

// The branch always holds one commit with the newest pull requests, so it does not grow forever.
// It is the only branch that is ever overwritten.
async function savePreviews(github: GitHub, pull: number, mine: TreeItem[]) {
  const readme = await github.blob(Buffer.from("Pictures shown in pull request comments by torinao. This branch is overwritten automatically and can be deleted at any time.\n"));
  for (let attempt = 0; attempt < 5; attempt++) {
    const head = await github.head(PREVIEWS);
    const others = head ? (await github.files(await github.treeOf(head))).filter(({ path }) => /^pr-\d+\//.test(path) && !path.startsWith(`pr-${pull}/`)) : [];
    const number = (path: string) => Number(path.slice(3, path.indexOf("/")));
    const keep = new Set([...new Set(others.map(({ path }) => number(path)))].sort((a, b) => b - a).slice(0, KEEP - 1));
    const tree = await github.tree([{ path: "README.md", mode: "100644", type: "blob", sha: readme }, ...others.filter(({ path }) => keep.has(number(path))), ...mine]);
    const commit = await github.commit("Pictures for pull request comments", tree, []);
    // Another pull request may have saved its pictures in the meantime.
    if (await github.head(PREVIEWS) !== head) continue;
    if (head) await github.move(PREVIEWS, commit, true); else await github.create(PREVIEWS, commit);
    return;
  }
  throw new Error(`Could not save to ${PREVIEWS}, because other runs keep changing it.`);
}

async function main() {
  const need = (name: string) => { const value = process.env[name]; if (!value) throw new Error(`${name} is missing. This command runs inside GitHub Actions.`); return value; };
  const event = JSON.parse(await readFile(need("GITHUB_EVENT_PATH"), "utf8")), pull = event.pull_request?.number as number | undefined;
  const ref = need("GITHUB_REF");
  if (pull === undefined && !ref.startsWith("refs/heads/")) throw new Error("torinao can only save pictures to a branch.");
  const message = await publish({
    github: new GitHub(need("GITHUB_REPOSITORY"), need("TORINAO_TOKEN"), process.env.GITHUB_API_URL), server: process.env.GITHUB_SERVER_URL ?? "https://github.com",
    sha: need("GITHUB_SHA"), report: need("TORINAO_REPORT"), configPath: process.env.TORINAO_CONFIG || "shots.yml", pull, branch: ref.slice("refs/heads/".length),
  });
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${message}\n`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error: Error) => { console.error(`::error::${error.message.replace(/%/g, "%25").replace(/\r?\n/g, "%0A")}`); process.exitCode = 1; });
