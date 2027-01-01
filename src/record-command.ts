import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseDocument } from "yaml";
import { ConfigError, parseConfig, type Step } from "./config.js";
import { startApp } from "./server.js";
import { Session } from "./session.js";
import { Window } from "./window.js";

const asYaml = (step: Step): Record<string, unknown> => {
  if (step.kind === "type") return { type: { into: step.target, text: step.text } };
  if (step.kind === "choose") return { choose: { from: step.target, option: step.option } };
  if (step.kind === "upload") return { upload: { into: step.target, file: step.file } };
  if (step.kind === "press") return { press: step.key };
  if (step.kind === "wait") return { wait: step.for };
  return { [step.kind]: step.target };
};

// Stands in for the person in tests: signs in through the open port, then uses the app.
export interface Person { signIn(port: number): Promise<void>; use(session: Session): Promise<void> }

// Waits for Enter, or for something else that ends the wait.
async function enter(question: string, other: Promise<unknown>): Promise<boolean> {
  const input = createInterface({ input: process.stdin, output: process.stdout }), stop = new AbortController();
  const cancelled = new Promise<never>((_, reject) => input.once("SIGINT", () => { console.log(); reject(new ConfigError("Stopped. Nothing was saved.")); }));
  try { return await Promise.race([cancelled, input.question(`  ${question} `, { signal: stop.signal }).then(() => true, () => false), other.then(() => false)]); }
  finally { stop.abort(); input.close(); }
}

export async function recordShot(root: string, path: string, name: string, { from, say, person, ready = async () => {} }: { from?: string; say: (text: string) => void; person?: Person; ready?: () => Promise<void> }): Promise<void> {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(name)) throw new ConfigError("Give the film a name made of letters, numbers, - and _, such as: torinao record workspace");
  const source = await readFile(path, "utf8").catch(() => { throw new ConfigError("There is no shots.yml yet. Run this first: torinao init"); });
  const config = parseConfig(source);
  if (config.shots.some(shot => shot.name.toLowerCase() === name.toLowerCase())) throw new ConfigError(`shots.yml already has a shot called "${name}". Pick another name, or remove that one first.`);
  if (from && !/^https?:\/\/[^\s/]+/.test(from)) throw new ConfigError("--from must start with http:// or https://.");

  if (!person && !process.stdin.isTTY) throw new ConfigError("Recording needs you: run it yourself in a terminal.");
  await ready();

  const start = from ?? config.url, app = from ? null : await startApp(config.start, config.url, root);
  let result: Awaited<ReturnType<Session["result"]>> = null, session: Session | null = null;
  try {
    const window = await Window.open(start, config.shots[0].viewport ?? { width: 1280, height: 800 }, Boolean(person));
    try {
      say("A browser window is open. Sign in if your app needs it, and go to where the film should begin.");
      while (!session) {
        if (person) await person.signIn(window.port); else if (!await enter("Then come back here and press Enter.", window.closed)) break;
        const pages = (await window.attach()).contexts()[0].pages(), page = pages.filter(page => page.url().startsWith(new URL(start).origin + "/")).at(-1);
        if (page) session = await Session.open(page);
        else if (person) break;
        else say(`The window is not on ${new URL(start).origin} yet.`);
      }
      if (session) {
        await session.start();
        const over = Promise.race([session.finished, window.closed]);
        if (person) { say("Recording."); await person.use(session); await over; }
        else { await enter("Recording. Use your app in the window. When you are done, press Stop and save there, or Enter here.", over); console.log(); }
        session.stop();
        result = await session.result();
      }
    } finally { await window.close(); }
  } finally { await app?.stop(); }
  if (!result) throw new ConfigError("Nothing was recorded, because the window was closed first.");
  if (!result.steps.length) throw new ConfigError("Nothing was recorded, because nothing was clicked or typed.");

  const { saved, steps, page } = result, uses = saved.answers.length > 0 || Boolean(saved.sockets) || saved.local.length + saved.session.length + saved.cookies.length > 0;
  const file = `.torinao/${name}.json`;
  if (uses) { await mkdir(join(root, ".torinao"), { recursive: true }); await writeFile(join(root, file), result.file); }
  const document = parseDocument(source);
  document.addIn(["shots"], document.createNode({ name, page, format: "webp", ...(uses ? { answers: file } : {}), ...(session!.serverLogin && config.login ? { login: true } : {}), steps: steps.map(asYaml) }));
  await writeFile(path, document.toString({ lineWidth: 0 }));

  say(`Added "${name}" with ${steps.length} ${steps.length === 1 ? "step" : "steps"} to shots.yml. You can edit them there.`);
  if (uses) {
    const places = [...new Set(saved.answers.map(({ url }) => new URL(url).host))];
    say(`Saved ${saved.answers.length} ${saved.answers.length === 1 ? "answer" : "answers"}${places.length ? ` from ${places.join(", ")}` : ""} in ${file}.${session!.cleaner.removed ? ` ${session!.cleaner.removed} passwords, keys and private numbers were taken out or replaced.` : ""}`);
    const files = saved.answers.filter(({ binary }) => binary).length;
    if (files) say(`${files} of them ${files === 1 ? "is a file, such as a picture or PDF, and was" : "are files, such as pictures or PDFs, and were"} saved as they are.`.replace("as they are", files === 1 ? "as it is" : "as they are"));
    say("Look through that file before you commit it. Emails, phone numbers and card numbers were replaced, but names and other text are what you saw on screen.");
  }
  for (const step of steps) if (step.kind === "upload" && !existsSync(join(root, step.file))) say(`Put ${step.file} next to shots.yml, or change its path there, so the upload can be filmed.`);
  const byPlace = steps.flatMap((step, i) => "target" in step && /:nth-of-type\(/.test(step.target) ? [i + 1] : []);
  if (byPlace.length) say(`${byPlace.length > 1 ? `Steps ${byPlace.slice(0, 5).join(", ")}${byPlace.length > 5 ? " and more are" : " are"}` : `Step ${byPlace[0]} is`} found by the place on the page, because no words there are its own. That can go wrong when the page changes. A data-testid on it is steadier: record again after adding it.`);
  if (saved.sockets) say(`Saved ${saved.sockets.reduce((sum, { messages }) => sum + messages.length, 0)} messages of ${saved.sockets.length} live ${saved.sockets.length === 1 ? "connection" : "connections"} as well.`);
  if (session!.serverLogin && !config.login) say("Your app keeps a cookie that only its server can read, and it was left out. If the film shows a login page, tell torinao how to sign in with a test account: https://github.com/Ninjax26/torinao#pages-behind-a-server-login");
  for (const note of session!.notes) say(`Note: ${note}`);
}
