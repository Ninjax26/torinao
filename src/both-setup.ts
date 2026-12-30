import { existsSync } from "node:fs";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { ConfigError, type Shot } from "./config.js";
import { findBuild } from "./demo.js";
import { ACTION, git, look, prepare, quote, setupOf, VERSION, type Project } from "./init.js";
import { repositoryOf } from "./pages.js";

const WORKFLOW = ".github/workflows/torinao-compare.yml";

export function compareFile(shot: string, project: Project, setup: Awaited<ReturnType<typeof setupOf>>, { build, folder, packaged, config }: { build: string | null; folder: string; packaged: boolean; config: string }): string {
  // These are left out of an upload otherwise.
  const hidden = folder.split("/").some(part => /^\../.test(part)) ? "\n          include-hidden-files: true" : "";
  return `# Shows the old and the new version of the app on a pull request, to click through. Made by torinao compare --pr.
name: Before and after
on: pull_request
concurrency:
  group: before-after-\${{ github.ref }}
  cancel-in-progress: true
permissions: {}

jobs:
  # Runs your build, so it can only read.
  build:
    # Pull requests from forks cannot write here, so there would be no place to show it.
    if: \${{ github.event.pull_request.head.repo.full_name == github.repository && github.actor != 'dependabot[bot]' }}
    strategy:
      matrix: { version: [before, after] }
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    permissions: { contents: read }
    steps:
      - uses: actions/checkout@v7
        with:
          ref: \${{ matrix.version == 'before' && github.event.pull_request.base.sha || github.sha }}
          persist-credentials: false
${packaged ? `${prepare(project.manager, setup)}\n` : ""}${build ? `      - run: ${build}\n` : ""}      - uses: actions/upload-artifact@v7
        with:
          name: app-\${{ matrix.version }}
          path: ${quote(folder)}
          if-no-files-found: error
          retention-days: 1${hidden}

  # Puts both into one page and tries it. It can only read, too.
  compare:
    needs: build
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    permissions: { contents: read }
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - uses: ${ACTION}/compare@${VERSION}
        with:
          name: ${shot}${config === "shots.yml" ? "" : `\n          config: ${quote(config)}`}

  # Can write to the pull request, so it never runs your app.
  publish:
    needs: compare
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    permissions: { pull-requests: write }
    steps:
      - uses: ${ACTION}/compare/publish@${VERSION}
`;
}

// Checks everything first, so that nothing is made when it cannot work.
export async function setupCompare(root: string, path: string, shot: Shot, given: string | undefined, say: (text: string) => void): Promise<void> {
  const top = await git(root, "rev-parse", "--show-toplevel"), repository = repositoryOf(await git(root, "remote", "get-url", "origin"));
  if (!top || !repository) throw new ConfigError("--pr shows both versions on pull requests, so this project has to be a git repository with a GitHub address as its origin.");
  if (await realpath(top) !== await realpath(root)) throw new ConfigError("This is a folder inside a bigger repository, which --pr cannot set up by itself. By hand: https://github.com/Ninjax26/torinao#compare-two-versions-by-clicking");
  if (existsSync(join(root, WORKFLOW))) throw new ConfigError(`${WORKFLOW} is already there. Delete it first if you want a new one.`);
  const found = given ?? await findBuild(root);
  if (!found || !existsSync(join(resolve(root, found), "index.html"))) throw new ConfigError(`${found ? `There is no index.html in ${found}` : "Could not find your built app"}. Build it first (often: npm run build), so that torinao knows where it ends up. If that is an unusual folder, name it: torinao compare ${shot.name} --pr --build <folder>`);
  const folder = relative(root, resolve(root, found)).split(sep).join("/") || ".";
  if (/^\.\.(\/|$)/.test(folder) || isAbsolute(folder)) throw new ConfigError(`${given} is outside this project, so GitHub would not have it.`);
  if (await git(root, "check-ignore", shot.answers!)) throw new ConfigError(`${shot.answers} is ignored by git, so GitHub could not use it. Read that file, and if everyone who sees this repository may read it, take it out of .gitignore.`);
  const project = await look(root), packaged = existsSync(join(root, "package.json"));
  const script = packaged && (JSON.parse(await readFile(join(root, "package.json"), "utf8")) as { scripts?: Record<string, string> }).scripts?.build;
  const build = script ? `${project.manager === "yarn" ? "yarn" : `${project.manager} run`} build` : null;
  await mkdir(dirname(join(root, WORKFLOW)), { recursive: true });
  await writeFile(join(root, WORKFLOW), compareFile(shot.name, project, await setupOf(root, project.manager), { build, folder, packaged, config: basename(path) }), { flag: "wx" });
  say(`\nMade ${WORKFLOW}`);
  if (!build && packaged) say(`\nLook at the build job in it. package.json has no build script, so ${folder} has to be in the repository.`);
  if ([".env", ".env.local", ".env.production"].some(name => existsSync(join(root, name)))) say(`\nYour app has a .env file, which GitHub does not see. If the build needs it, add those values to the build step. They end up in the page, so never put a secret there.`);
  say(`\nNothing is on GitHub yet:
  1. Read ${shot.answers} once more. Everyone who can see your pull requests can read what is in it.
  2. Commit that file, ${WORKFLOW} and ${basename(path)}, and push.
  3. Open a pull request that changes how your app looks.

After about two minutes, a comment on it leads to both versions. They are in the new Artifacts tab, which GitHub still calls a preview:
everyone who wants to see it turns it on once, under their profile picture, Feature preview, Pull Request Artifacts.`);
}
