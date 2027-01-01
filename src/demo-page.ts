import type { Saved } from "./answers.js";
import type { Box } from "./both-page.js";
import type { fakeSockets, matcher } from "./sockets.js";

// file: the answer is a file next to the page. Its body is empty here.
export type DemoData = Omit<Saved, "about" | "answers" | "databases"> & { databases?: Database[] } & { answers: (Saved["answers"][number] & { file?: string })[]; settings: [string, string][]; page: string; built: string[]; typed?: string[]; link?: { href: string; text: string }; credit: boolean };

type Path = { keyPath?: string; keyPathArray?: string[] };
// The browser's database, as Playwright writes it down.
export type Database = { name: string; version: number; stores: ({ name: string; autoIncrement: boolean; records: { key?: unknown; keyEncoded?: unknown; value?: unknown; valueEncoded?: unknown }[]; indexes: ({ name: string; multiEntry: boolean; unique: boolean } & Path)[] } & Path)[] };

// Runs in the visitor's browser before the app does, and stands in for the server. It is written into
// a file as text, so it can use nothing from outside itself. With inPage, it is part of a page that shows two versions.
export function demoPage(data: DemoData, match: typeof matcher, sockets: typeof fakeSockets, inPage: Box | null = null) {
  type Kept = DemoData["answers"][number];
  const realFetch = window.fetch.bind(window), RealDate = Date, SLOW = /event-stream|ndjson/;
  // The app may live in a folder of the site. This file is at the top of it.
  const home = inPage ? new URL(inPage.home) : new URL(".", (document.currentScript as HTMLScriptElement).src), inside = (url: URL) => url.origin === location.origin && url.pathname.startsWith(home.pathname) ? url.pathname.slice(home.pathname.length) : null;
  // The demo lives somewhere else than the app did, so what the app asked of its own server is looked up under that one.
  const serverOf = (url: URL) => url.origin === location.origin && data.app ? new URL(data.app).host : url.host;

  // ---- What the browser kept. The visitor's own storage for this address is not read or changed.
  // It may be blocked, for example inside a frame on another site.
  let real: Storage | null = null; try { real = window.sessionStorage; } catch { /* the demo then starts over on every page */ }
  const KEEP = "torinao-demo:" + home.pathname;
  type State = { local: [string, string][]; session: [string, string][]; cookies: [string, string][]; shift: number; at: number; used: number[]; id: number };
  const pairs = (list: { name: string; value: string }[]): [string, string][] => list.map(({ name, value }) => [name, value]);
  let before: State | null = null;
  try { before = JSON.parse(real?.getItem(KEEP) ?? "null") as State | null; } catch { /* storage is blocked */ }
  const first = !before, state: State = before ?? { local: pairs(data.local), session: pairs(data.session), cookies: pairs(data.cookies), shift: RealDate.parse(data.date) + 1000 - RealDate.now(), at: -1, used: [], id: RealDate.now() };
  const keep = () => { try { real?.setItem(KEEP, JSON.stringify(state)); } catch { /* full or blocked: the demo then starts over on the next page */ } };
  if (first) {
    const theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light", names = new Set(data.settings.map(([name]) => name));
    state.local = [...state.local.filter(([name]) => !names.has(name)), ...data.settings.map(([name, value]): [string, string] => [name, value.replaceAll("{theme}", theme)])];
  }
  type Methods = { getItem(key: string): string | null; key(i: number): string | null; setItem(key: string, value: string): void; removeItem(key: string): void; clear(): void };
  const stand = new Map<Storage, Methods>();
  const storage = (name: "local" | "session") => {
    const map = new Map(state[name]), save = () => { state[name] = [...map]; keep(); };
    const methods = {
      getItem: (key: string) => map.get(String(key)) ?? null, key: (i: number) => [...map.keys()][i] ?? null,
      setItem: (key: string, value: string) => { map.set(String(key), String(value)); save(); },
      removeItem: (key: string) => { map.delete(String(key)); save(); }, clear: () => { map.clear(); save(); },
    };
    const proxy = new Proxy(Object.create(Storage.prototype) as Storage, {
      get: (_, key) => key === "length" ? map.size : key in methods ? methods[key as keyof typeof methods] : typeof key === "string" ? map.get(key) : undefined,
      set: (_, key, value) => { methods.setItem(String(key), value as string); return true; },
      has: (_, key) => key in methods || map.has(String(key)), deleteProperty: (_, key) => { methods.removeItem(String(key)); return true; },
      ownKeys: () => [...map.keys()], getOwnPropertyDescriptor: (_, key) => map.has(String(key)) ? { value: map.get(String(key)), enumerable: true, configurable: true, writable: true } : undefined,
    });
    stand.set(proxy, methods);
    Object.defineProperty(window, `${name}Storage`, { value: proxy, configurable: true });
  };
  storage("local"); storage("session"); keep();
  // Some libraries call Storage.prototype.setItem themselves.
  for (const name of ["getItem", "key", "setItem", "removeItem", "clear"] as const) {
    const own = Storage.prototype[name] as (...input: unknown[]) => unknown;
    Storage.prototype[name] = function (this: Storage, ...input: unknown[]) { const mine = stand.get(this)?.[name] as typeof own | undefined; return mine ? mine(...input) : own.apply(this, input); } as never;
  }
  const cookies = new Map(state.cookies);
  Object.defineProperty(document, "cookie", {
    configurable: true, get: () => [...cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    set: (text: string) => {
      const [, name, value, rest] = /^\s*([^=;]+)=([^;]*)(.*)$/.exec(text) ?? [];
      if (!name) return;
      if (/max-age=(0|-)|expires=[^;]*19[67]\d/i.test(rest)) cookies.delete(name); else cookies.set(name, value);
      state.cookies = [...cookies]; keep();
    },
  });

  // ---- The clock starts when the recording did, so logins are still good and "2 minutes ago" still true.
  // After ten minutes it goes back five, over and over, or a tab left open would find its login has ended.
  const began = RealDate.parse(data.date) + 1000, MINUTE = 60_000;
  const now = () => { const passed = RealDate.now() + state.shift - began; return began + (passed < 10 * MINUTE ? passed : 5 * MINUTE + passed % (5 * MINUTE)); };
  window.Date = new Proxy(RealDate, {
    construct: (target, args, self) => args.length ? Reflect.construct(target, args, self === window.Date ? target : self) as Date : Reflect.construct(target, [now()], self === window.Date ? target : self) as Date,
    apply: () => new RealDate(now()).toString(), get: (target, key) => key === "now" ? now : Reflect.get(target, key) as unknown,
  });

  RealDate.prototype.constructor = window.Date;
  const format = Object.getOwnPropertyDescriptor(Intl.DateTimeFormat.prototype, "format")!, inParts = Intl.DateTimeFormat.prototype.formatToParts;
  Object.defineProperty(Intl.DateTimeFormat.prototype, "format", { ...format, get() { const own = format.get!.call(this) as (date?: Date | number) => string; return (date?: Date | number) => own(date ?? now()); } });
  Intl.DateTimeFormat.prototype.formatToParts = function (date) { return inParts.call(this, date ?? now()); };

  // ---- The browser's database, where Firebase and others keep the login. The demo has its own, next to the visitor's.
  const PLACE = `torinao-demo ${home.pathname} `, mine = `${PLACE}${state.id} `;
  let factory: IDBFactory | null = null; try { factory = window.indexedDB; } catch { /* it is blocked, so there is nothing to keep apart */ }
  // A frame that is kept apart has none, although it says so only when asked.
  if (window.origin === "null") factory = null;
  if (factory) {
    const open = factory.open.bind(factory), drop = factory.deleteDatabase.bind(factory), all = factory.databases?.bind(factory);
    const bytes = (text: string) => Uint8Array.from(atob(text), letter => letter.charCodeAt(0)), ARRAYS: Record<string, new (buffer: ArrayBuffer) => unknown> = { i8: Int8Array, ui8: Uint8Array, ui8c: Uint8ClampedArray, i16: Int16Array, ui16: Uint16Array, i32: Int32Array, ui32: Uint32Array, f32: Float32Array, f64: Float64Array, bi64: BigInt64Array, bui64: BigUint64Array };
    const plain = (value: any, seen: unknown[] = []): unknown => {
      if (Array.isArray(value)) {
        const [kind, ...rest] = value, list = () => rest.map(item => plain(item, seen));
        if (kind === "a") { const out: unknown[] = []; seen.push(out); out.push(...list()); return out; }
        if (kind === "s") { const out = new Set(); seen.push(out); for (const item of list()) out.add(item); return out; }
        const out: Record<string, unknown> = {}, map = new Map(); seen.push(kind === "m" ? map : out);
        for (let i = 0; i < rest.length; i += 2) { if (kind === "m") map.set(plain(rest[i], seen), plain(rest[i + 1], seen)); else if (rest[i] !== "__proto__") out[rest[i]] = plain(rest[i + 1], seen); }
        return kind === "m" ? map : out;
      }
      if (!value || typeof value !== "object") return value;
      if ("ref" in value) return seen[value.ref - 1]; if ("d" in value) return new RealDate(value.d); if ("bi" in value) return BigInt(value.bi); if ("u" in value) return value.u; if ("r" in value) return new RegExp(value.r.p, value.r.f);
      if ("ta" in value) return new ARRAYS[value.ta.k](bytes(value.ta.b).buffer); if ("ab" in value) return bytes(value.ab.b).buffer;
      return ({ null: null, NaN, Infinity, "-Infinity": -Infinity, "-0": -0 } as Record<string, unknown>)[value.v];
    };
    const path = ({ keyPath, keyPathArray }: { keyPath?: string; keyPathArray?: string[] }) => keyPathArray ?? keyPath ?? null;
    // The app may open its database right away. The browser lets it wait until this is done, because this came first.
    if (first) for (const { name, version, stores } of data.databases ?? []) {
      const request = open(mine + name, version);
      request.onupgradeneeded = () => {
        for (const store of stores) {
          const made = request.result.createObjectStore(store.name, { keyPath: path(store), autoIncrement: store.autoIncrement });
          for (const index of store.indexes) made.createIndex(index.name, path(index)!, { unique: index.unique, multiEntry: index.multiEntry });
          for (const record of store.records) { const key = record.keyEncoded === undefined ? record.key : plain(record.keyEncoded); made.put(record.valueEncoded === undefined ? record.value : plain(record.valueEncoded), ...(key === undefined || path(store) !== null ? [] : [key as IDBValidKey])); }
        }
      };
      request.onsuccess = () => request.result.close();
    }
    // Visits from more than a day ago are cleared away.
    if (first) void all?.().then(list => { for (const { name } of list) if (name?.startsWith(PLACE) && RealDate.now() - Number(name.slice(PLACE.length).split(" ")[0]) > 86_400_000) drop(name); }, () => {});
    IDBFactory.prototype.open = (name, version) => version === undefined ? open(mine + name) : open(mine + name, version);
    IDBFactory.prototype.deleteDatabase = name => drop(mine + name);
    if (all) IDBFactory.prototype.databases = async () => (await all()).filter(({ name }) => name?.startsWith(mine)).map(({ name, version }) => ({ name: name!.slice(mine.length), version }));
    const own = Object.getOwnPropertyDescriptor(IDBDatabase.prototype, "name")!;
    Object.defineProperty(IDBDatabase.prototype, "name", { ...own, get() { const name = own.get!.call(this) as string; return name.startsWith(mine) ? name.slice(mine.length) : name; } });
  }

  // Other places where a page can keep something.
  // In a frame that is kept apart, even asking for these is an error.
  const there = <T>(ask: () => T): T | null => { try { return ask() ?? null; } catch { return null; } };
  if (there(() => window.caches)) {
    const store = CacheStorage.prototype, { open, has, delete: drop, keys } = store;
    const own = async (list: CacheStorage) => (await keys.call(list)).filter(name => name.startsWith(mine)).map(name => name.slice(mine.length));
    store.open = function (name) { return open.call(this, mine + name); }; store.has = function (name) { return has.call(this, mine + name); };
    store.delete = function (name) { return drop.call(this, mine + name); }; store.keys = function () { return own(this); };
    store.match = async function (request, options) { for (const name of options?.cacheName === undefined ? await own(this) : [options.cacheName]) { const found = await has.call(this, mine + name) && await (await open.call(this, mine + name)).match(request, options); if (found) return found; } return undefined; };
  }
  if (there(() => navigator.storage?.getDirectory)) { const top = navigator.storage.getDirectory.bind(navigator.storage); navigator.storage.getDirectory = async () => (await top()).getDirectoryHandle(mine.trim().replace(/[^\w-]+/g, "-"), { create: true }); }
  if ("cookieStore" in window) Object.defineProperty(window, "cookieStore", { value: undefined, configurable: true });

  // ---- Finding the answer.
  const all = data.answers, WRITE = (item: Kept) => !/^(GET|HEAD)$/.test(item.method);
  const { differ, read, samePath } = match(() => JSON.stringify([all, data.sockets]));
  const spent = new Set(state.used);
  // What someone typed earlier in the recording may be part of this answer, although the visitor has not done that here.
  // Only words that were typed into the app count, because settings such as "user" are in many answers.
  const words = new Set(data.typed), typed = (value: unknown): string[] => typeof value === "string" ? words.has(value.trim()) ? [value.trim()] : [] : value && typeof value === "object" ? Object.values(value).flatMap(typed) : [];
  const ahead = (pick: number): string | undefined => {
    if (!words.size) return undefined;
    const skipped = all.slice(0, pick).filter((item, i) => WRITE(item) && !spent.has(i)), known = all.filter((item, i) => i === pick ? false : i < pick && (!WRITE(item) || spent.has(i))).map(item => `${item.ask ?? ""} ${item.body}`).join(" ") + (all[pick].ask ?? "");
    return skipped.flatMap(item => typed(read(item.ask))).find(text => all[pick].body.includes(JSON.stringify(text).slice(1, -1)) && !known.includes(JSON.stringify(text).slice(1, -1)));
  };
  const find = (method: string, url: URL, ask: string | undefined): { answer: Kept | null; instead: string[]; early?: string } => {
    const local = inside(url), path = local === null ? url.pathname : "/" + local; let instead: string[] = [], least = Infinity;
    let fits = all.flatMap((item, i) => {
      const saved = new URL(item.url);
      if (item.method !== method || !samePath(saved.pathname, path)) return [];
      const words = differ({ ask: read(item.ask), search: Object.fromEntries(saved.searchParams) }, { ask: read(ask), search: Object.fromEntries(url.searchParams) });
      // The nearest question that was recorded is the one worth suggesting.
      if (words?.length && words.length <= least) { if (words.length < least) instead = []; least = words.length; instead.push(...words); }
      return words && !words.length ? [i] : [];
    });
    if (!fits.length) return { answer: null, instead: [...new Set(instead)] };
    // Two servers may use the same address for different things.
    const same = fits.filter(i => new URL(all[i].url).host === serverOf(url)); if (same.length) fits = same;
    // The visitor may do less than was recorded. They see things as they were after what they did last, not later.
    const next = all.findIndex((item, i) => i > state.at && WRITE(item)), end = next < 0 ? all.length : next;
    const here = fits.filter(i => i > state.at && i < end), fresh = (list: number[]) => list.find(i => !spent.has(i));
    const pick = WRITE(all[fits[0]]) ? fresh(fits) ?? fits.at(-1)! : fresh(here) ?? here.at(-1) ?? fits.filter(i => i <= state.at).at(-1) ?? fits[0];
    const early = WRITE(all[pick]) ? ahead(pick) : undefined;
    spent.add(pick); state.used = [...spent];
    if (WRITE(all[pick])) { state.at = pick; asked?.(pick); }
    keep();
    return { answer: all[pick], instead: [], early };
  };

  // ---- Small notes for the visitor.
  let touched = 0, box: ShadowRoot | null = null, timer = 0, watch = 0;
  for (const kind of ["pointerdown", "keydown", "submit"]) addEventListener(kind, event => { if (event.isTrusted) touched = performance.now(); }, true);
  const note = (text: string) => {
    if (!box) return;
    const line = box.querySelector("p")!; line.textContent = text; line.hidden = false;
    clearTimeout(timer); timer = window.setTimeout(() => { line.hidden = true; }, 6000);
  };
  // Many apps do not expect a failed answer. They stop, and leave an empty page or the crash page of
  // Next.js or React Router, where nothing can be clicked. Then this says why, and offers a way back.
  const CRASHED = /^(This page couldn.t load|Application error: a client-side exception|Unexpected Application Error!)/;
  const stopped = () => {
    if (document.querySelectorAll("body *").length > 300) return false;
    const text = document.body.innerText.trim();
    return text ? CRASHED.test(text) : ![...document.querySelectorAll("canvas,img,svg,video,iframe,input")].some(el => el.getClientRects().length);
  };
  const lookout = (hint: string) => {
    const end = performance.now() + 6000; let since = 0;
    clearInterval(watch);
    watch = window.setInterval(() => {
      const card = box?.querySelector("section"); if (!card || !document.body) return;
      if (!stopped()) { since = 0; card.hidden = true; if (performance.now() > end) clearInterval(watch); return; }
      // An app may be empty for a moment while it goes from one page to the next.
      since ||= performance.now(); if (!card.hidden || performance.now() - since < 900) return;
      card.querySelector("strong")!.textContent = "The app stopped here, because that is not part of this demo."; card.querySelector("span")!.textContent = hint; card.hidden = false; box!.querySelector("p")!.hidden = true;
      card.querySelector("button")!.focus({ preventScroll: true });
    }, 150);
  };
  const frame = () => {
    const host = document.createElement("torinao-demo"), sheet = new CSSStyleSheet();
    box = host.attachShadow({ mode: "open" });
    sheet.replaceSync(`:host{all:initial;font:13px/1.45 system-ui,sans-serif}[hidden]{display:none!important}
      p,div,section{position:fixed;z-index:2147483647;background:#17181b;color:#f4f4f2;box-shadow:0 2px 12px #0004}
      p{top:12px;left:50%;transform:translateX(-50%);width:max-content;max-width:min(420px,calc(100vw - 48px));box-sizing:border-box;margin:0;padding:10px 14px;border-radius:8px}
      section{top:50%;left:50%;transform:translate(-50%,-50%);width:max-content;max-width:min(380px,calc(100vw - 32px));box-sizing:border-box;padding:20px 22px;border-radius:10px;text-align:center;font-size:14px}
      strong,span{display:block;text-wrap:balance}span{margin-top:6px;color:#c9c9c4;overflow-wrap:anywhere}section button{margin-top:16px;padding:7px 16px;background:#f4f4f2;color:#17181b;font-weight:600}section button:hover,section button:focus-visible{background:#fff;outline:2px solid #fff;outline-offset:2px}
      div{left:50%;bottom:0;transform:translateX(-50%);display:inline-flex;align-items:center;gap:2px;padding:2px 3px;border-radius:6px 6px 0 0;font-size:11px;white-space:nowrap;width:max-content;max-width:calc(100vw - 12px);box-sizing:border-box;flex-wrap:wrap;justify-content:center}
      button,a{all:unset;cursor:pointer;padding:1px 7px;border-radius:4px}a{text-decoration:underline;text-underline-offset:2px}button:hover,button:focus-visible,a:hover,a:focus-visible{background:#fff2}`);
    box.adoptedStyleSheets = [sheet];
    const line = document.createElement("p"), pill = document.createElement("div"), button = (text: string, act: () => void) => { const made = document.createElement("button"); made.textContent = text; made.onclick = act; return made; };
    line.hidden = true; line.setAttribute("role", "status");
    const again = () => { try { real?.removeItem(KEEP); } catch { /* nothing was kept */ } location.assign(home.href); };
    const card = document.createElement("section");
    card.hidden = true; card.setAttribute("role", "alert"); card.append(document.createElement("strong"), document.createElement("span"), button("Start over", again));
    // It says what this is, then makes itself small, because it lies on top of the app.
    const to = (text: string, href: string) => { const made = document.createElement("a"); made.textContent = text; made.href = href; made.target = "_blank"; made.rel = "noopener"; return made; };
    const more: HTMLElement[] = [button("Start over", again), ...(data.credit ? [to("Made with Torinao", "https://github.com/Ninjax26/torinao")] : []), button("Hide", () => { pill.hidden = true; })];
    const name = button("", () => open(more[0].hidden)), open = (yes: boolean) => { name.textContent = yes ? "Demo with recorded data" : "Demo"; name.setAttribute("aria-expanded", String(yes)); for (const item of more) item.hidden = !yes; };
    pill.append(name, ...(data.link ? [to(data.link.text, data.link.href)] : []), ...more); box.append(line, card, pill);
    // That page has a bar of its own.
    if (inPage) pill.hidden = true;
    // Beside the page rather than in it, because some apps draw the whole page anew.
    document.documentElement.append(host);
    open(first); if (first) setTimeout(() => { if (!pill.matches(":hover, :focus-within")) open(false); }, 7000);
  };
  if (document.body) frame(); else addEventListener("DOMContentLoaded", frame);

  // ---- Standing in for the server.
  const refuse = (what: string, instead: string[]) => {
    console.info(`Torinao demo: ${what} was not recorded.`);
    const texts = instead.filter(text => /[a-z]{2}/i.test(text) && text.length < 90).slice(0, 3);
    const tip = texts.length ? `Try: ${texts.map(text => `“${text}”`).join(" or ")}` : "";
    if (performance.now() - touched < 2500) note(tip ? `This demo only has what was recorded. ${tip}` : "That is not part of this demo.");
    lookout(tip);
  };
  const wait = (ms: number, signal?: AbortSignal | null) => new Promise<void>((resolve, reject) => {
    const gone = () => { clearTimeout(id); reject(signal!.reason as Error); }, id = setTimeout(() => { signal?.removeEventListener("abort", gone); resolve(); }, ms);
    if (signal?.aborted) gone(); else signal?.addEventListener("abort", gone, { once: true });
  });
  const built = new Set(data.built);
  const isBuilt = (path: string) => { let file = path; try { file = decodeURIComponent(path); } catch { /* it is not a file then */ } file = file.replace(/\/$/, ""); return [file, `${file}.html`, file ? `${file}/index.html` : "index.html"].some(name => built.has(name)); };
  const reply = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init), url = new URL(request.url);
    if (!/^https?:$/.test(url.protocol)) return realFetch(input, init);
    const method = request.method, type = request.headers.get("content-type") ?? "", upload = /multipart\/form-data/.test(type);
    const body = method === "GET" || method === "HEAD" || upload ? "" : await request.clone().text();
    const { answer, instead, early } = find(method, url, body || undefined), here = inside(url);
    if (!answer && here !== null && /^(GET|HEAD)$/.test(method) && isBuilt(here)) return realFetch(input, init);
    await wait(90, request.signal);
    if (!answer) {
      refuse(`${method} ${url.pathname}`, instead);
      return new Response(JSON.stringify({ error: "not_in_demo", message: "That is not part of this demo.", detail: "That is not part of this demo." }), { status: 503, headers: { "content-type": "application/json" } });
    }
    if (early && performance.now() - touched < 2500) note(`In the recording, “${early}” was there before this, so you see it too.`);
    if (upload) note("This demo shows the recorded result. Your file was not sent anywhere.");
    const headers = new Headers(answer.type ? { "content-type": answer.type } : {}), empty = [204, 205, 304].includes(answer.status);
    let content: BodyInit | null = empty ? null : answer.body;
    if (answer.file) content = (await realFetch(new URL(answer.file, home))).body;
    else if (!empty && SLOW.test(answer.type)) {
      // Answers that came in bit by bit do so again, in about two seconds.
      const parts = answer.body.match(/[^\n]*\n+|[^\n]+$/g) ?? [], text = new TextEncoder(), pause = Math.min(60, 2000 / parts.length);
      content = new ReadableStream({ async start(stream) { try { for (const part of parts) { await wait(pause, request.signal); stream.enqueue(text.encode(part)); } stream.close(); } catch (error) { stream.error(error); } } });
    }
    const response = new Response(content, { status: answer.status, headers });
    Object.defineProperty(response, "url", { value: url.href });
    return response;
  };
  window.fetch = reply;
  // A form that the app does not handle itself would leave the demo for a server that is not there.
  addEventListener("submit", event => { const form = event.target as HTMLFormElement; if (!event.defaultPrevented && form.method === "post") { event.preventDefault(); refuse(`form ${form.action}`, []); } });
  // Sent by code, a form does not announce itself.
  const submit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () { if (this.method === "post") refuse(`form ${this.action}`, []); else submit.call(this); };

  class DemoRequest extends EventTarget {
    static UNSENT = 0; static OPENED = 1; static HEADERS_RECEIVED = 2; static LOADING = 3; static DONE = 4;
    UNSENT = 0; OPENED = 1; HEADERS_RECEIVED = 2; LOADING = 3; DONE = 4;
    readyState = 0; status = 0; statusText = ""; responseURL = ""; response: unknown = ""; responseText = ""; responseXML = null; responseType = ""; timeout = 0; withCredentials = false;
    onreadystatechange = null; onloadstart = null; onprogress = null; onload = null; onloadend = null; onerror = null; onabort = null; ontimeout = null;
    upload = Object.assign(new EventTarget(), { onprogress: null, onload: null, onloadend: null, onerror: null }); private waits = true;
    private method = "GET"; private url = ""; private headers = new Headers(); private got = new Headers(); private stop = new AbortController();
    open(method: string, url: string | URL, waits = true) { this.waits = waits; this.method = method.toUpperCase(); this.url = new URL(url, document.baseURI).href; this.headers = new Headers(); this.stop = new AbortController(); this.move(1); }
    setRequestHeader(name: string, value: string) { this.headers.append(name, value); }
    getResponseHeader(name: string) { return this.got.get(name); }
    getAllResponseHeaders() { return [...this.got].map(([name, value]) => `${name}: ${value}\r\n`).join(""); }
    overrideMimeType() { /* the recorded type is used */ }
    abort() { if (this.readyState === 1 || this.readyState === 2 || this.readyState === 3) { this.stop.abort(); this.move(4); this.tell("abort"); this.tell("loadend"); } this.readyState = 0; }
    private tell(kind: string, size = 0) { const event = new ProgressEvent(kind, { lengthComputable: size > 0, loaded: size, total: size }); this.dispatchEvent(event); }
    private move(to: number) { this.readyState = to; this.dispatchEvent(new Event("readystatechange")); }
    override dispatchEvent(event: Event) { const own = (this as unknown as Record<string, unknown>)[`on${event.type}`]; const result = super.dispatchEvent(event); if (typeof own === "function") own.call(this, event); return result; }
    send(body?: XMLHttpRequestBodyInit | null) {
      if (!this.waits) {
        // Very old code stops the page until the answer is there.
        const { answer } = find(this.method, new URL(this.url), typeof body === "string" ? body : undefined);
        this.status = answer?.status ?? 503; this.got = new Headers(answer?.type ? { "content-type": answer.type } : {}); this.responseURL = this.url; this.responseText = answer?.body ?? ""; this.response = this.responseText;
        if (!answer) refuse(`${this.method} ${new URL(this.url).pathname}`, []);
        this.move(4); this.tell("load"); this.tell("loadend"); return;
      }
      const { stop } = this; this.tell("loadstart");
      void (async () => {
        try {
          const answer = await reply(this.url, { method: this.method, headers: this.headers, body: /^(GET|HEAD)$/.test(this.method) ? undefined : body, signal: stop.signal });
          this.status = answer.status; this.statusText = answer.statusText; this.got = answer.headers; this.responseURL = this.url; this.move(2);
          const bytes = await answer.arrayBuffer(); if (stop.signal.aborted) return;
          if (this.responseType === "arraybuffer") this.response = bytes;
          else if (this.responseType === "blob") this.response = new Blob([bytes], { type: this.got.get("content-type") ?? "" });
          else { this.responseText = new TextDecoder().decode(bytes); this.response = this.responseText; if (this.responseType === "json") { try { this.response = JSON.parse(this.responseText); } catch { this.response = null; } } }
          this.move(3); this.tell("progress", bytes.byteLength); this.move(4); this.tell("load", bytes.byteLength);
        } catch { if (stop.signal.aborted) return; this.status = 0; this.move(4); this.tell("error"); }
        this.tell("loadend");
      })();
    }
  }
  window.XMLHttpRequest = DemoRequest as unknown as typeof XMLHttpRequest;

  class DemoEvents extends EventTarget {
    static CONNECTING = 0; static OPEN = 1; static CLOSED = 2; CONNECTING = 0; OPEN = 1; CLOSED = 2;
    readyState = 0; withCredentials = false; readonly url: string; private stop = new AbortController();
    onopen: unknown; onmessage: unknown; onerror: unknown;
    constructor(url: string | URL) { super(); this.url = new URL(url, document.baseURI).href; void this.run(); }
    close() { this.readyState = 2; this.stop.abort(); }
    private tell(event: Event) { this.dispatchEvent(event); const own = (this as unknown as Record<string, unknown>)[`on${event.type}`]; if (typeof own === "function") own.call(this, event); }
    private async run() {
      try {
        const answer = await reply(this.url, { signal: this.stop.signal });
        if (!answer.ok || !answer.body) throw new Error();
        this.readyState = 1; this.tell(new Event("open"));
        const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader();
        for (let rest = ""; ;) {
          const { value, done } = await reader.read(); rest += (value ?? "").replaceAll("\r", "");
          for (let end; (end = rest.indexOf("\n\n")) >= 0; rest = rest.slice(end + 2)) {
            let kind = "message", id = ""; const lines: string[] = [];
            for (const line of rest.slice(0, end).split("\n")) { const [, name, text] = /^(\w+): ?(.*)$/.exec(line) ?? []; if (name === "event") kind = text; if (name === "id") id = text; if (name === "data") lines.push(text); }
            if (lines.length) this.tell(new MessageEvent(kind, { data: lines.join("\n"), lastEventId: id, origin: new URL(this.url).origin }));
          }
          if (done) return; // The recording ends here. The connection stays open and quiet.
        }
      } catch { if (this.readyState !== 2) { this.readyState = 2; this.tell(new Event("error")); } }
    }
  }
  window.EventSource = DemoEvents as unknown as typeof EventSource;

  const asked = sockets(data.sockets ?? [], match(() => JSON.stringify([all, data.sockets])), { after: state.at, pace: true, own: false, missing: (path, instead) => refuse(`live connection ${path}`, instead) });
  navigator.sendBeacon = () => true;
  if (there(() => navigator.serviceWorker)) navigator.serviceWorker.register = () => new Promise(() => {});

  // Pictures and documents are asked for by the page itself and not by code. Recorded ones come from their files.
  const kept = all.filter(item => item.file && item.method === "GET").map(item => ({ url: new URL(item.url), file: item.file! }));
  const swap = (address: string): string => {
    let url: URL; try { url = new URL(address, document.baseURI); } catch { return address; }
    if (!/^https?:$/.test(url.protocol)) return address;
    const local = inside(url), path = local === null ? url.pathname : "/" + local; if (local !== null && isBuilt(local)) return inPage?.show(local) ?? address;
    const fits = kept.filter(item => samePath(item.url.pathname, path) && !differ(Object.fromEntries(item.url.searchParams), Object.fromEntries(url.searchParams))?.length);
    const found = fits.find(item => item.url.host === serverOf(url)) ?? fits[0];
    return found ? inPage?.show(found.file) ?? new URL(found.file, home).href : address;
  };
  const swapSet = (list: string) => { for (const part of list.split(/,\s+/)) { const address = part.trim().split(/\s+/)[0], next = swap(address); if (next !== address) return next; } return list; };
  if (kept.length || inPage) {
    const change = (name: string, value: string) => name === "srcset" ? swapSet(value) : swap(value), SHOWN = "img,source,video,audio,iframe,embed,object";
    for (const [kind, name] of [[HTMLImageElement, "src"], [HTMLImageElement, "srcset"], [HTMLSourceElement, "src"], [HTMLSourceElement, "srcset"], [HTMLMediaElement, "src"], [HTMLVideoElement, "poster"], [HTMLIFrameElement, "src"], [HTMLEmbedElement, "src"], [HTMLObjectElement, "data"]] as const) {
      const own = Object.getOwnPropertyDescriptor(kind.prototype, name)!;
      Object.defineProperty(kind.prototype, name, { ...own, set(value: string) { own.set!.call(this, change(name, String(value))); } });
    }
    const set = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) { set.call(this, name, /^(src|srcset|poster|data)$/i.test(name) && this.matches(SHOWN) ? change(name.toLowerCase(), String(value)) : value); };
    // Some apps write their pages as text.
    new MutationObserver(changes => {
      for (const { addedNodes } of changes) for (const node of addedNodes) if (node instanceof Element) for (const item of [node, ...node.querySelectorAll(SHOWN)]) if (item.matches(SHOWN)) for (const name of ["src", "srcset", "poster", "data"]) {
        const value = item.getAttribute(name), next = value ? change(name, value) : value; if (next !== value) set.call(item, name, next!);
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  }

  // The demo begins where the recording did.
  if (first && location.pathname === home.pathname && !location.search && !location.hash && data.page !== "/") {
    const page = data.page.replace(/^\//, ""), file = page.split(/[?#]/)[0];
    // Some apps have a file for every page. Others have one, which finds the page by its address.
    if (file && isBuilt(file)) location.replace(home.pathname + page);
    // A frame that is kept apart may not change its address in every browser. The app then begins at its first page.
    else try { history.replaceState(null, "", home.pathname + page); } catch { /* so it does */ }
  }
}
