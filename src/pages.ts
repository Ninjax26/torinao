import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import { parseDocument } from "yaml";
import { ConfigError, type Config, type Shot } from "./config.js";
import { ACTION, git, look, mainBranch, markReadme, prepare, quote, readmeOf, setupOf, titleOf, VERSION, type Project } from "./init.js";

const WORKFLOW = ".github/workflows/torinao-demo.yml", BUTTON = "live-demo.svg";

// The repository on GitHub that a remote address belongs to.
export function repositoryOf(remote: string): { owner: string; name: string } | null {
  const [, owner, name] = /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com(?:-[\w.-]+)?[:/])([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(remote.trim()) ?? [];
  return owner && name ? { owner, name } : null;
}
// you.github.io is your own page, and every other repository is a folder on it.
export function addressOf({ owner, name }: { owner: string; name: string }): string {
  const host = `${owner.toLowerCase()}.github.io`;
  return name.toLowerCase() === host ? `https://${host}/` : `https://${host}/${name}/`;
}

// Routers read the whole address, so inside a folder they find no page unless they are told about it.
async function routerNeedsFolder(root: string): Promise<string | null> {
  const pack = JSON.parse(await readFile(join(root, "package.json"), "utf8").catch(() => "{}")) as Record<string, Record<string, string> | undefined>, uses = { ...pack.dependencies, ...pack.devDependencies };
  const router = uses["react-router-dom"] || uses["react-router"] ? "React Router" : uses["vue-router"] ? "Vue Router" : uses["@tanstack/react-router"] ? "TanStack Router" : null;
  if (!router) return null;
  const files = (await readdir(join(root, "src"), { recursive: true, withFileTypes: true }).catch(() => [])).filter(item => item.isFile() && /\.(m?[jt]sx?|vue)$/.test(item.name));
  for (const file of files) if (/\bbasename\b|\bbasepath\b|BASE_URL/.test(await readFile(join(file.parentPath, file.name), "utf8"))) return null;
  return `${router} has to know that folder too: ${router === "Vue Router" ? "createWebHistory(import.meta.env.BASE_URL)" : `${router === "React Router" ? "basename" : "basepath"}={import.meta.env.BASE_URL} in Vite`}.`;
}

type Build = { run?: string; env?: string; generator?: string; unsure?: string };
// How to build the app so that it knows which folder of the site it lives in.
export async function buildFor(root: string, manager: Project["manager"]): Promise<Build> {
  const pack = JSON.parse(await readFile(join(root, "package.json"), "utf8").catch(() => "{}")) as { scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const script = pack.scripts?.build, uses = { ...pack.dependencies, ...pack.devDependencies }, plain = `${manager === "yarn" ? "yarn" : `${manager} run`} build`;
  if (!script) return existsSync(join(root, "package.json")) ? { unsure: "package.json has no build script, so the built files have to be in the repository." } : {};
  // What is added to the command reaches only the last part of the script.
  const last = script.split(/&&|;/).at(-1)!.trim(), extra = (option: string): Build => ({ run: `${plain}${manager === "npm" ? " --" : ""} ${option}`, env: "BASE" });
  if (uses.next) return ["js", "cjs", "mjs"].some(end => existsSync(join(root, `next.config.${end}`))) || !existsSync(join(root, "next.config.ts")) ? { run: plain, generator: "next" } : { run: plain, unsure: "GitHub cannot set basePath in next.config.ts, so set it there yourself." };
  if (uses["@sveltejs/kit"]) return { run: plain, generator: "sveltekit" };
  if (/^(npx )?(vite( build)?|astro build)\b/.test(last) && !/--base\b/.test(last)) return extra('--base="$BASE/"');
  if (/^(npx )?ng build\b/.test(last) && !/--base-href\b/.test(last)) return extra('--base-href="$BASE/"');
  if (/^(npx )?react-scripts build\b/.test(last)) return { run: plain, env: "PUBLIC_URL" };
  return { run: plain, unsure: "Torinao does not know this build script." };
}

export function pagesFile(shot: string, project: Project, branch: string, build: Build, setup: Awaited<ReturnType<typeof setupOf>>, { packaged, config, folder }: { packaged: boolean; config: string; folder?: string }): string {
  return `# Puts the live demo on GitHub Pages, and makes it again on every push. Made by torinao demo --pages.
name: Live demo
on:
  push:
    branches: [${quote(branch)}]
  workflow_dispatch:
concurrency: { group: pages }
permissions: {}

jobs:
  # Runs your build, so it can only read. If the demo does not work, nothing is put online.
  build:
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    permissions: { contents: read, pages: read }
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
${packaged ? prepare(project.manager, setup) : "      - uses: actions/setup-node@v7\n        with: { node-version: 22 }"}
      - id: pages
        uses: actions/configure-pages@v6${build.generator ? `\n        with: { static_site_generator: ${build.generator} }` : ""}
${build.run ? `      - run: ${build.run}\n${build.env ? `        env: { ${build.env}: "\${{ steps.pages.outputs.base_path }}" }\n` : ""}` : ""}      - uses: ${ACTION}/demo@${VERSION}
        with:
          name: ${shot}
          at: \${{ steps.pages.outputs.base_path }}/${folder ? `\n          build: ${quote(folder)}` : ""}${config === "shots.yml" ? "" : `\n          config: ${quote(config)}`}

  deploy:
    needs: build
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    permissions: { pages: write, id-token: write }
    environment: { name: github-pages, url: "\${{ steps.deploy.outputs.page_url }}" }
    steps:
      - id: deploy
        uses: actions/deploy-pages@v5
`;
}

// A button that looks the same in GitHub's light and dark mode. It is kept in the project, so nothing is loaded from elsewhere.
const button = `<svg xmlns="http://www.w3.org/2000/svg" width="172" height="40" viewBox="0 0 172 40" role="img" aria-label="Try the live demo"><rect width="172" height="40" rx="8" fill="#0f6b4a"/><path d="M18 13v14l11-7z" fill="#ffcf4a"/><text x="40" y="25.5" fill="#fff" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif" font-size="15" font-weight="600" textLength="116" lengthAdjust="spacingAndGlyphs">Try the live demo</text></svg>\n`;

// A repository has one Pages site. Something that is already there must not be replaced.
async function taken(root: string): Promise<string | null> {
  const folder = join(root, ".github/workflows");
  for (const file of (await readdir(folder).catch(() => [])).filter(name => /\.ya?ml$/.test(name) && name !== basename(WORKFLOW))) {
    if (/actions\/deploy-pages|gh-pages/.test(await readFile(join(folder, file), "utf8"))) return `.github/workflows/${file} already does that`;
  }
  if (await git(root, "branch", "--remotes", "--list", "*/gh-pages")) return "there is a gh-pages branch";
  return ["CNAME", "docs/CNAME"].some(file => existsSync(join(root, file))) ? "there is a CNAME file for a site of its own" : null;
}

export type Pages = { address: string; write(say: (text: string) => void): Promise<void> };
// Checks everything first, so that nothing is made when it cannot work. write() then makes the files.
export async function pages(root: string, path: string, config: Config, shot: Shot, { build: given, test = true }: { build?: string; test?: boolean } = {}): Promise<Pages> {
  const top = await git(root, "rev-parse", "--show-toplevel"), repository = repositoryOf(await git(root, "remote", "get-url", "origin"));
  if (!top || !repository) throw new ConfigError("--pages puts the demo on GitHub Pages, so this project has to be a git repository with a GitHub address as its origin.");
  const guide = "https://github.com/Ninjax26/torinao#put-the-demo-online";
  if (await realpath(top) !== await realpath(root)) throw new ConfigError(`This is a folder inside a bigger repository, which --pages cannot set up by itself. By hand: ${guide}`);
  const address = addressOf(repository), used = existsSync(join(root, WORKFLOW)) ? null : await taken(root);
  if (used) throw new ConfigError(`This repository already uses GitHub Pages: ${used}. It has only one Pages site, so the demo would replace it.\nPut the demo in a folder of that site instead. Where the site is made, before it is uploaded:\n\n  npx torinao demo ${shot.name} --out <folder of the site>/demo --at ${new URL("demo/", address).pathname}\n\nMore: ${guide}`);
  // GitHub builds the app again in a copy of the repository, so the folder has to be inside it.
  const folder = given === undefined ? undefined : relative(root, resolve(root, given)).split(sep).join("/") || ".";
  if (folder && (/^\.\.(\/|$)/.test(folder) || isAbsolute(folder))) throw new ConfigError(`${given} is outside this project, so GitHub would not have it. With --pages, --build has to be a folder that your build makes inside the project.`);
  // One site shows one demo. Saying yes here would promise something that the workflow does not do.
  const settings = existsSync(join(root, WORKFLOW)) ? (await readFile(join(root, WORKFLOW), "utf8")).split(`${ACTION}/demo@`)[1] ?? "" : "", online = /^\s+name: ([\w-]+)\s*$/m.exec(settings)?.[1];
  if (online && online !== shot.name) throw new ConfigError(`${WORKFLOW} already puts "${online}" online. To show "${shot.name}" instead, change the name near the end of that file.`);
  if (online && folder && !settings.includes(`build: ${quote(folder)}`)) throw new ConfigError(`${WORKFLOW} is already there, but does not use the folder ${folder}. Add this below "name: ${online}" near its end:\n\n          build: ${quote(folder)}`);
  if (shot.answers && await git(root, "check-ignore", shot.answers)) throw new ConfigError(`${shot.answers} is ignored by git, so GitHub could not make the demo. Read that file, and if it may be public, take it out of .gitignore.`);

  return { address, async write(say) {
    const made: string[] = [], project = await look(root), source = `https://github.com/${repository.owner}/${repository.name}`;
    const put = async (file: string, text: string) => { await mkdir(dirname(join(root, file)), { recursive: true }); await writeFile(join(root, file), text); made.push(file); };
    const build = await buildFor(root, project.manager);
    if (!existsSync(join(root, WORKFLOW))) await put(WORKFLOW, pagesFile(shot.name, project, await mainBranch(root), build, await setupOf(root, project.manager), { packaged: existsSync(join(root, "package.json")), config: basename(path), folder }));

    // Visitors can find their way back from the demo.
    const document = parseDocument(await readFile(path, "utf8"));
    if (!document.has("demo")) { document.set("demo", { link: source }); await writeFile(path, document.toString({ lineWidth: 0 })); made.push(basename(path)); }

    if (config.readme) {
      const file = config.readme === "README.md" ? await readmeOf(root) : config.readme, readme = await readFile(resolve(root, file), "utf8").catch(() => null);
      if (!readme?.includes(BUTTON) && !readme?.includes(address)) {
        const picture = join(config.out, BUTTON).split(sep).join("/"), from = relative(dirname(resolve(root, file)), resolve(root, picture)).split(sep).join("/");
        await put(picture, button);
        await put(file, markReadme(readme, titleOf(readme) ?? project.name, `<a href="${address}"><img alt="Try the live demo" src="${posix.normalize(from)}" height="40"></a>`));
      }
    }
    say(made.length ? `\nMade or changed: ${made.join(", ")}` : `\n${WORKFLOW} and the button in your README are already there.`);
    if (build.unsure) say(`\nLook at the build step in ${WORKFLOW}. ${build.unsure} The app has to know that it will live at ${new URL(address).pathname}.`);
    if ([".env", ".env.local", ".env.production"].some(name => existsSync(join(root, name)))) say(`\nYour app has a .env file, which GitHub does not see. If the build needs it, add those values to the build step in ${WORKFLOW}. They end up in the demo, so never put a secret there.`);
    if (!test) say("\nHere the demo was not tried, but GitHub always tries it, and puts it online only if it works.");
    const place = new URL(address).pathname, router = place === "/" ? null : await routerNeedsFolder(root);
    if (router) say(`\nThe demo will live in the folder ${place}. ${router}`);
    if (place !== "/" && build.env === "BASE") say(`\nTo try it here exactly as GitHub will make it:\n  ${build.run!.replace('"$BASE/"', place)}\n  npx torinao demo ${shot.name} --at ${place}${folder ? ` --build ${/^[\w./-]+$/.test(folder) ? folder : JSON.stringify(folder)}` : ""}`);
    say(`\nNothing is online yet. To publish the demo:\n  1. Read ${shot.answers ?? "the recording"} once more. After this, anyone can read what is in it.\n  2. On GitHub, open Settings, then Pages, and choose "GitHub Actions" as the source: ${source}/settings/pages\n     If a site is already there, it would be replaced. Then use --at and --out instead.\n     With a free GitHub plan, Pages needs a public repository.\n  3. Commit these files together with ${shot.answers ? `${shot.answers} and ` : ""}${basename(path)}, and push. The demo-site folder is only for you to look at, so leave it out.\n\nIt will be at ${address} a few minutes later, and is made again on every push.`);
  } };
}
