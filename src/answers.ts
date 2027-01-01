import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import type { BrowserContext, Request, Route } from "playwright";
import { Cleaner } from "./clean.js";
import { ConfigError } from "./config.js";
import type { Socket } from "./sockets.js";

// What the server said while someone used the app, so the app can be shown again without it.
export type Answer = { method: string; url: string; ask?: string; status: number; type: string; body: string; binary?: true };
type Kept = { name: string; value: string };
export type Saved = {
  about: string; date: string;
  local: Kept[]; session: Kept[]; cookies: Kept[]; databases?: unknown[];
  answers: Answer[]; sockets?: Socket[];
  // Where the app was when it was recorded. Its own requests can then be told apart from those to other servers.
  app?: string;
};
export const ABOUT = "Made by torinao record. Look through it before you commit it: it holds what the server answered while you used the app.";

// Files the dev server makes from the code must stay live, because they are what changes.
const CODE = /\/_next\/|\/__nextjs|\/@(vite|fs|id|react-refresh)|\/__vite|\/node_modules\/|[?&]_rsc=|\.hot-update\.|\.(m?[jt]sx?|css|scss|map|vue|svelte|astro|woff2?)(\?|$)/;
export const isAnswer = (request: Request, app: string): boolean => {
  const kind = request.resourceType(), url = request.url();
  if (!/^https?:/.test(url) || CODE.test(url) || request.headers()["next-action"] || request.headers().rsc) return false;
  if (["xhr", "fetch", "eventsource"].includes(kind)) return true;
  // Pictures and documents from another server may need the login as well.
  return new URL(url).origin !== app && (["image", "media"].includes(kind) || kind === "document" && request.frame().parentFrame() !== null);
};
export const askOf = (request: Request, cleaner: Cleaner): string | undefined => {
  const data = request.postData();
  return data === null || /multipart\/form-data/.test(request.headers()["content-type"] ?? "") ? undefined : cleaner.json(data);
};

export async function loadAnswers(path: string): Promise<Saved> {
  let raw: Saved;
  try { raw = JSON.parse(await readFile(path, "utf8")); } catch (error) { throw new ConfigError((error as NodeJS.ErrnoException).code === "ENOENT" ? `Could not find ${path}. Make it with: torinao record` : `${path} is not valid JSON.`); }
  if (!Array.isArray(raw?.answers) || Number.isNaN(Date.parse(raw.date))) throw new ConfigError(`${path} was not made by torinao record.`);
  return { ...raw, local: raw.local ?? [], session: raw.session ?? [], cookies: raw.cookies ?? [] };
}

// JSON object key order and query key order need not match the order used when recording.
const sameBody = (before?: string, now?: string): boolean => {
  if (before === now) return true;
  if (before === undefined || now === undefined) return false;
  try { return isDeepStrictEqual(JSON.parse(before), JSON.parse(now)); } catch { return false; }
};
const query = (search: string): string => {
  const params = new URLSearchParams(search); params.sort(); return params.toString();
};

// Finds the answer to a request. Two servers may use the same address, such as /status, for different things, so the server
// that was asked comes first. A film may also run at another address than the recording, which is fine as long as only one
// server can be meant. Old recordings may rely on the next answer from the same
// address, but the caller must know when replay used that fallback rather than a matching request.
export class Book {
  private used = new Set<Answer>();
  constructor(private readonly answers: Answer[]) {}
  find(method: string, url: string, ask?: string, onFallback?: () => void): Answer | null {
    const { pathname, search } = new URL(url), operation = (text?: string) => { try { return JSON.parse(text!).operationName as unknown; } catch { return undefined; } };
    const { host } = new URL(url), hostOf = (item: Answer) => new URL(item.url).host;
    const all = this.answers.filter(item => item.method === method && new URL(item.url).pathname === pathname && operation(item.ask) === operation(ask));
    const own = all.filter(item => hostOf(item) === host), here = own.length ? own : all;
    // This server was recorded, but not here, or several others were and it is unclear which one this is.
    const stranger = !own.length && (this.answers.some(item => hostOf(item) === host) || new Set(all.map(hostOf)).size > 1);
    const exact = here.filter(item => new URL(item.url).search === search && item.ask === ask);
    const equivalent = exact.length ? [] : here.filter(item => query(new URL(item.url).search) === query(search) && sameBody(item.ask, ask));
    const matched = exact.length ? exact : equivalent;
    const from = matched.length ? matched : here;
    // Asking again gives the next answer, which is how apps wait for something to finish.
    const answer = from.find(item => !this.used.has(item)) ?? from.at(-1) ?? null;
    if (answer) { this.used.add(answer); if (!matched.length || stranger) onFallback?.(); }
    return answer;
  }
}

// Answers the app's requests from the file. Returns the requests that were not in it.
export async function replay(context: BrowserContext, saved: Saved, app: string): Promise<Set<string>> {
  const missing = new Set<string>(), cleaner = new Cleaner(JSON.stringify([saved.local, saved.session, saved.answers]));
  // A recording from an older version may hold a number that is replaced today. Both sides are cleaned the same way, so they still meet.
  const asked = new Map(saved.answers.map(answer => [{ ...answer, url: cleaner.request(answer.url), ...(answer.ask === undefined ? {} : { ask: cleaner.json(answer.ask) }) }, answer])), book = new Book([...asked.keys()]);
  // The app may be filmed at another address than it was recorded at.
  const asRecorded = (url: string) => saved.app && new URL(url).origin === app ? saved.app + url.slice(app.length) : url;
  await context.route(url => /^https?:$/.test(url.protocol), async (route: Route) => {
    const request = route.request();
    if (!isAnswer(request, app)) return route.fallback();
    const { origin, pathname } = new URL(request.url()), label = `${request.method()} ${origin === app ? "" : origin}${pathname}`;
    const answer = book.find(request.method(), cleaner.request(asRecorded(request.url())), askOf(request, cleaner), () => missing.add(`${label} (replay used a fallback for a different recorded request)`));
    if (answer) {
      // Live messages that followed from this may come now.
      if (!/^(GET|HEAD)$/.test(answer.method)) await request.frame().evaluate(i => (window as unknown as { __torinaoAsked?: (i: number) => void }).__torinaoAsked?.(i), saved.answers.indexOf(asked.get(answer)!)).catch(() => {});
      const origin = request.headers().origin;
      return route.fulfill({
        status: answer.status, contentType: answer.type || undefined, body: answer.binary ? Buffer.from(answer.body, "base64") : answer.body,
        headers: { "cache-control": "no-store", ...(origin ? { "access-control-allow-origin": origin, "access-control-allow-credentials": "true", "access-control-expose-headers": "*" } : {}) },
      });
    }
    missing.add(label);
    // Nothing leaves this computer while saved answers are in use.
    return origin === app ? route.fallback() : route.abort();
  });
  return missing;
}
