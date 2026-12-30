#!/usr/bin/env node
import { appendFile, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { GitHub, GitHubError } from "./github.js";

// This runs in the job that can write to the pull request, so it never starts the app. The page comes from a job that ran
// the pull request's own code. It is only passed on, and GitHub shows it in a frame that is kept apart from everything else.
const MARKER = "<!-- torinao compare -->", NAME = "Before and after", MOST = 16 * 1024 * 1024;

export async function publishBoth({ github, server, pull, head, html }: { github: GitHub; server: string; pull: number; head: string; html: string }): Promise<string> {
  if (Buffer.byteLength(html) > MOST) throw new Error("The page is larger than the 16 MB that GitHub takes.");
  const number = await github.artifact(pull, NAME, html, head).catch((error: Error) => {
    if (error instanceof GitHubError && error.status === 403) throw new Error(`GitHub did not let torinao write to the pull request. The publish job needs "pull-requests: write". (${error.message})`);
    throw error;
  });
  await github.comment(pull, MARKER, [`**torinao** · [Use the old and the new version](${server}/${github.repo}/pull/${pull}/artifacts/${number}) of the app, next to each other.`, "",
    "What you click or type in one also happens in the other. No server is needed.", "",
    `<sub>Made at ${head.slice(0, 7)}. The link opens the Artifacts tab, which is new. If you do not have it: your profile picture, Feature preview, Pull Request Artifacts.</sub>`].join("\n"), "");
  return `Both versions are on #${pull}.`;
}

async function main() {
  const need = (name: string) => { const value = process.env[name]; if (!value) throw new Error(`${name} is missing. This command runs inside GitHub Actions.`); return value; };
  const event = JSON.parse(await readFile(need("GITHUB_EVENT_PATH"), "utf8")), pull = event.pull_request?.number as number | undefined, head = event.pull_request?.head?.sha as string | undefined;
  if (!pull || !head) throw new Error("There is no pull request here. Use on: pull_request in the workflow.");
  const html = await readFile(need("TORINAO_PAGE"), "utf8").catch(() => { throw new Error("The page is missing. Look at the compare job, which should have made it."); });
  const message = await publishBoth({ github: new GitHub(need("GITHUB_REPOSITORY"), need("TORINAO_TOKEN"), process.env.GITHUB_API_URL), server: process.env.GITHUB_SERVER_URL ?? "https://github.com", pull, head, html });
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${message}\n`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error: Error) => { console.error(`::error::${error.message.replace(/%/g, "%25").replace(/\r?\n/g, "%0A")}`); process.exitCode = 1; });
