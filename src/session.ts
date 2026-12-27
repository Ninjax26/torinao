import type { BrowserContext, Page, Response } from "playwright";
import { ABOUT, askOf, isAnswer, type Answer, type Saved } from "./answers.js";
import { Cleaner } from "./clean.js";
import type { Step } from "./config.js";

type Heard = { at: number } & ({ kind: "click"; target: string } | { kind: "type"; target: string; text: string } | { kind: "press"; key: string } | { kind: "choose"; target: string; option: string } | { kind: "upload"; target: string; file: string } | { kind: "scroll"; target: string });
const MOST = 8 * 1024 * 1024;

// Watches someone use the app, from start() to stop(). Signing in happens before that and is never recorded.
export class Session {
  readonly cleaner = new Cleaner();
  private state: "ready" | "recording" | "done" = "ready";
  private heard: Heard[] = [];
  private answers: { order: number; answer: Answer }[] = [];
  private work = new Map<Promise<void>, string>();
  // Copies of answers that arrive bit by bit, oldest first. See watch().
  private streams = new Map<string, string[]>();
  private order = 0;
  private path = "/"; private kept!: Omit<Saved, "about" | "answers">;
  readonly notes = new Set<string>();
  private finish!: () => void;
  // Settles when the person presses stop or closes the window.
  readonly finished = new Promise<void>(resolve => { this.finish = resolve; });
  private last = "";

  private constructor(private readonly context: BrowserContext, readonly page: Page, private readonly app: string) {}

  // page is where the person is now. Their app may be the live site.
  static async open(page: Page): Promise<Session> {
    const context = page.context(), app = new URL(page.url()), session = new Session(context, page, app.origin);
    await context.exposeBinding("__torinao", async (_, message: { kind: string } & Record<string, string>) => session.message(message));
    await context.addInitScript(watch);
    context.on("response", response => { if (session.state === "recording") session.keep(response); });
    page.on("websocket", socket => { if (session.state === "recording" && new URL(socket.url()).host !== app.host) session.notes.add(`The app uses a live connection (${new URL(socket.url()).host}), which cannot be saved yet.`); });
    page.on("close", () => session.stop());
    return session;
  }

  private async message(message: { kind: string } & Record<string, string>): Promise<string> {
    if (message.kind === "state") return this.state;
    if (message.kind === "stop") this.stop();
    else if (message.kind === "stream") this.streams.set(message.of, [...this.streams.get(message.of) ?? [], message.body]);
    else if (this.state === "recording") this.hear({ ...message, at: Date.now() } as unknown as Heard);
    return this.state;
  }

  async start() {
    const url = new URL(this.page.url());
    this.path = url.pathname + url.search + url.hash;
    // The browser only tells what a site stored for pages opened since we connected.
    await this.page.reload({ waitUntil: "commit" });
    const state = await this.context.storageState({ indexedDB: true }) as { cookies: { name: string; value: string; httpOnly: boolean; domain: string }[]; origins: { origin: string; localStorage: { name: string; value: string }[]; indexedDB?: unknown[] }[] };
    const own = state.origins.find(({ origin }) => origin === this.app), clean = ({ name, value }: { name: string; value: string }) => ({ name, value: String(this.cleaner.value(value, name)) });
    const session = await this.page.evaluate(() => Object.entries(sessionStorage).map(([name, value]) => ({ name, value: String(value) })));
    const databases = this.cleaner.value(own?.indexedDB ?? []) as unknown[];
    // Supabase and others cut a long cookie into name.0, name.1 and so on. Whole, it can be read and cleaned.
    const cookies = state.cookies.filter(cookie => url.hostname.endsWith(cookie.domain.replace(/^\./, ""))), whole = new Map<string, string>();
    for (const cookie of cookies.filter(({ httpOnly }) => !httpOnly).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))) {
      const name = cookie.name.replace(/\.\d+$/, ""); whole.set(name, (whole.get(name) ?? "") + cookie.value);
    }
    // Cookies only the server can read are its login, so they are left out.
    for (const cookie of cookies) if (cookie.httpOnly) this.cleaner.secret(cookie.value);
    this.kept = {
      date: new Date().toISOString(), local: (own?.localStorage ?? []).map(clean), session: session.map(clean),
      cookies: [...whole].map(([name, value]) => clean({ name, value })),
      ...(databases.length ? { databases } : {}),
    };
    this.state = "recording";
    // Loading the page again makes sure that everything it needs at the start is saved too.
    await this.page.reload({ waitUntil: "load" }).catch(() => {});
  }
  stop() { this.state = "done"; this.finish(); }

  private keep(response: Response) {
    const request = response.request();
    if (!isAnswer(request, this.app) || request.method() === "OPTIONS") return;
    const order = this.order++;
    for (const [name, value] of Object.entries(request.headers())) if (/^authorization$|api-?key|token/i.test(name)) this.cleaner.secret(value.replace(/^\w+ /, ""));
    const where = `${request.method()} ${new URL(request.url()).pathname}`;
    const job = (async () => {
      const type = response.headers()["content-type"] ?? "";
      if (/javascript|text\/css|text\/x-component|font\//.test(type)) return;
      const data = [204, 205, 304].includes(response.status()) || response.status() >= 300 && response.status() < 400 ? Buffer.alloc(0) : await response.body().catch(() => this.stream(`${request.method()} ${request.url()}`));
      if (response.status() >= 300 && response.status() < 400) return;
      if (!data) { this.notes.add(`${where} was still loading when you stopped, so it was not saved.`); return; }
      if (data.length > MOST) { this.notes.add(`${where} is larger than 8 MB, so it was not saved.`); return; }
      const readable = /json|text|xml|x-ndjson|event-stream|urlencoded/.test(type) || !type;
      const ask = askOf(request, this.cleaner);
      this.answers.push({ order, answer: { method: request.method(), url: this.cleaner.request(request.url()), ...(ask === undefined ? {} : { ask }), status: response.status(), type, body: readable ? this.cleaner.json(data.toString("utf8")) : data.toString("base64"), ...(readable ? {} : { binary: true as const }) } });
    })();
    this.work.set(job, where); void job.finally(() => this.work.delete(job));
  }
  // Apps often hang up when the last word has arrived, and the browser then forgets the answer. Our copy still has it.
  private async stream(of: string): Promise<Buffer | null> {
    for (let i = 0; i < 20; i++) { const text = this.streams.get(of)?.shift(); if (text !== undefined) return Buffer.from(text); await new Promise(resolve => setTimeout(resolve, 100)); }
    return null;
  }

  private hear(item: Heard) {
    const last = this.heard.at(-1), key = JSON.stringify({ ...item, at: 0 });
    if (item.kind === "type") {
      // Every letter reports the whole field, so only the newest is kept. Clicking the field first is part of typing.
      if (last?.kind === "type" && last.target === item.target) { last.text = item.text; last.at = item.at; return; }
      if (last?.kind === "click" && last.target === item.target) this.heard.pop();
    }
    if (item.kind === "scroll" && last?.kind === "scroll") this.heard.pop();
    if (item.kind === "click" && key === this.last && last && item.at - last.at < 400) return;
    this.last = key; this.heard.push(item);
  }

  steps(): Step[] {
    const ended = Date.now(), clean = (text: string) => this.cleaner.text(text);
    return this.heard.flatMap((item, i): Step[] => {
      if (item.kind === "press") return [{ kind: "press", key: item.key }];
      // The page shows the replaced addresses when it is filmed, so what is clicked is named the same way.
      const next = this.heard[i + 1], target = clean(item.target);
      if (item.kind === "scroll") return (next?.at ?? ended + 9999) - item.at > 1500 ? [{ kind: "scroll", target }] : [];
      if (item.kind === "type") return item.text.trim() ? [{ kind: "type", target, text: clean(item.text.trimEnd()) }] : [];
      if (item.kind === "choose") return [{ kind: "choose", target, option: clean(item.option) }];
      if (item.kind === "upload") return [{ kind: "upload", target, file: item.file }];
      return [{ kind: "click", target }];
    });
  }
  // file is the finished text of what is saved.
  async result(): Promise<{ page: string; steps: Step[]; saved: Saved; file: string } | null> {
    if (!this.kept) return null;
    await Promise.race([Promise.all(this.work.keys()), new Promise(resolve => setTimeout(resolve, 5000))]);
    for (const where of this.work.values()) this.notes.add(`${where} was still loading when you stopped, so it was not saved.`);
    const saved: Saved = { about: ABOUT, ...this.kept, answers: this.answers.sort((a, b) => a.order - b.order).map(({ answer }) => answer) };
    return { page: new URL(this.cleaner.url(this.app + this.path)).href.slice(this.app.length), steps: this.steps(), saved, file: this.cleaner.sweep(JSON.stringify(saved, null, 1)) + "\n" };
  }
}

// Runs in the page. Names what is clicked the way a person would, and shows the start and stop button.
function watch() {
  if (window.top !== window) return;
  const send = (message: object): Promise<string> => (window as unknown as { __torinao: (message: object) => Promise<string> }).__torinao(message);
  const plain = window.fetch;
  window.fetch = async (...input) => {
    const response = await plain.apply(window, input);
    try {
      if (response.body && /ndjson|event-stream|jsonl|json-seq|octet-stream|text\/plain/.test(response.headers.get("content-type") ?? "")) {
        const method = (input[1]?.method ?? (input[0] instanceof Request ? input[0].method : "GET")).toUpperCase(), of = `${method} ${response.url}`;
        void response.clone().text().then(body => send({ kind: "stream", of, body }), () => {});
      }
    } catch { /* The app gets its answer either way. */ }
    return response;
  };
  const squash = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
  const ACTS = "button,a[href],input,select,textarea,summary,label,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=switch],[role=option],[contenteditable=true],[contenteditable='']";
  const visible = (el: Element) => { const box = el.getBoundingClientRect(); return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== "hidden"; };
  const name = (el: Element): string => {
    const ids = el.getAttribute("aria-labelledby");
    const byId = ids ? squash(ids.split(/\s+/).map(id => document.getElementById(id)?.textContent ?? "").join(" ")) : "";
    if (byId) return byId;
    const label = squash(el.getAttribute("aria-label")); if (label) return label;
    if (el.matches("input,select,textarea")) {
      const field = el as HTMLInputElement;
      if (["submit", "button", "reset"].includes(field.type)) return squash(field.value);
      const own = field.labels?.[0]; if (own) { const copy = own.cloneNode(true) as Element; copy.querySelectorAll("input,select,textarea,button").forEach(item => item.remove()); const text = squash(copy.textContent); if (text) return text; }
      return squash(field.placeholder);
    }
    return squash((el as HTMLElement).innerText ?? el.textContent) || squash(el.querySelector("img[alt]")?.getAttribute("alt")) || squash(el.getAttribute("title"));
  };
  const path = (el: Element): string => {
    const test = el.getAttribute("data-testid"); if (test) return `[data-testid=${JSON.stringify(test)}]`;
    if (el.id && !/\d{2,}|:/.test(el.id) && document.querySelectorAll(`#${CSS.escape(el.id)}`).length === 1) return `#${CSS.escape(el.id)}`;
    const parts: string[] = [];
    for (let at: Element | null = el; at && at !== document.documentElement; at = at.parentElement) {
      if (at !== el && at.id && !/\d{2,}|:/.test(at.id)) { parts.unshift(`#${CSS.escape(at.id)}`); break; }
      const same = at.parentElement ? [...at.parentElement.children].filter(item => item.tagName === at!.tagName) : [];
      parts.unshift(at.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(at) + 1})` : ""));
      if (at === document.body) break;
    }
    return `css=${parts.join(" > ")}`;
  };
  // Words are used when they lead back to the same thing, because they still work after a redesign.
  const describe = (el: Element, field = false): string => {
    const own = name(el);
    if (own && own.length <= 60 && !/^[.#[]|^css=/.test(own)) {
      const pool = [...document.querySelectorAll(field ? "input,textarea,select,[contenteditable]" : ACTS)].filter(visible).filter(item => { const other = name(item); return field ? other === own : other === own || other.toLowerCase().includes(own.toLowerCase()); });
      const exact = pool.filter(item => name(item) === own);
      if (exact.length === 1 || !exact.length && pool[0] === el) return own;
    }
    return path(el);
  };
  const real = (event: Event) => { const el = event.composedPath()[0] as Element | undefined; return event.isTrusted && el instanceof Element && !event.composedPath().includes(host) ? el : null; };
  const isText = (el: Element): el is HTMLInputElement => el.matches("textarea,[contenteditable=true],[contenteditable=''],input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=reset],[type=file],[type=range],[type=color])");

  addEventListener("click", event => {
    const el = real(event); if (!el) return;
    const act = el.closest(ACTS) ?? el;
    if (act.matches("select,option,input[type=file]")) return;
    // A label passes its click on to its field, which reports it.
    if (act.matches("label") && (act as HTMLLabelElement).control) return;
    if (isText(act)) return;
    if (!act.matches(ACTS) && !name(act)) return;
    void send({ kind: "click", target: describe(act) });
  }, true);
  addEventListener("input", event => {
    const el = real(event); if (!el || !isText(el)) return;
    void send({ kind: "type", target: describe(el, true), text: el.type === "password" ? "demo-password" : el.value ?? el.textContent ?? "" });
  }, true);
  addEventListener("change", event => {
    const el = event.target; if (!(el instanceof Element)) return;
    if (el instanceof HTMLSelectElement && event.isTrusted) void send({ kind: "choose", target: describe(el, true), option: squash(el.selectedOptions[0]?.textContent) });
    if (el instanceof HTMLInputElement && el.type === "file" && el.files?.length) void send({ kind: "upload", target: name(el) ? describe(el, true) : path(el), file: el.files[0].name });
  }, true);
  const shortcut = (event: KeyboardEvent) => event.metaKey || event.ctrlKey ? "ControlOrMeta+" : "";
  addEventListener("keydown", event => {
    const el = real(event); if (!el || !["Enter", "Escape"].includes(event.key) || event.isComposing) return;
    if (event.key === "Enter" && !shortcut(event)) {
      // On a button or link this is a click, which is heard already.
      if (el.matches("button,a[href],summary,select,[type=button],[type=submit]")) return;
      // In a longer text Enter starts a new line, unless the app uses it to send.
      if (el.matches("textarea,[contenteditable]") || (el as HTMLElement).isContentEditable) { setTimeout(() => { if (event.defaultPrevented && !event.shiftKey) void send({ kind: "press", key: "Enter" }); }); return; }
    }
    void send({ kind: "press", key: shortcut(event) + event.key });
  }, true);
  addEventListener("drop", event => {
    const el = real(event), file = event.dataTransfer?.files[0]; if (!el || !file) return;
    let near: Element | null = el, field: Element | null = null; while (near && !field) { field = near.querySelector("input[type=file]"); near = near.parentElement; }
    if (field) void send({ kind: "upload", target: name(field) ? describe(field, true) : path(field), file: file.name });
  }, true);
  let wheel = 0, timer = 0;
  addEventListener("wheel", event => {
    if (!event.isTrusted) return;
    wheel += Math.abs(event.deltaY); clearTimeout(timer);
    timer = window.setTimeout(() => {
      const moved = wheel; wheel = 0; if (moved < 250) return;
      const middle = innerHeight / 2, near = [...document.querySelectorAll("h1,h2,h3,h4,p,button,a,li,td")].filter(visible).map(el => ({ el, text: squash(el.textContent), away: Math.abs(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2 - middle) })).filter(({ text }) => text && text.length <= 60).sort((a, b) => a.away - b.away)[0];
      if (near) void send({ kind: "scroll", target: near.text });
    }, 250);
  }, { capture: true, passive: true });

  const host = document.createElement("div");
  host.style.cssText = "all:initial;position:fixed;z-index:2147483647;left:50%;top:6px;transform:translateX(-50%)";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>div{display:flex;gap:8px;align-items:center;cursor:move;user-select:none;font:12px/1.3 system-ui,sans-serif;color:#fff;background:#1b1d24;padding:4px 5px 4px 11px;border-radius:9px;box-shadow:0 4px 16px rgb(0 0 0/.3)}button{font:600 12px system-ui,sans-serif;color:#1b1d24;background:#ffc45c;border:0;border-radius:6px;padding:5px 9px;cursor:pointer}i{width:8px;height:8px;border-radius:50%;background:#ff5a4f}</style><div><i></i><span></span><button type="button"></button></div>`;
  const text = root.querySelector("span")!, button = root.querySelector("button")!;
  text.textContent = "Recording"; button.textContent = "Stop and save";
  // It can be dragged away from what it covers.
  root.querySelector("div")!.onpointerdown = down => {
    if (down.target === button) return;
    const box = host.getBoundingClientRect(), move = (event: PointerEvent) => { host.style.transform = "none"; host.style.left = `${box.left + event.clientX - down.clientX}px`; host.style.top = `${box.top + event.clientY - down.clientY}px`; };
    addEventListener("pointermove", move); addEventListener("pointerup", () => removeEventListener("pointermove", move), { once: true });
  };
  button.onclick = () => { host.remove(); void send({ kind: "stop" }); };
  const mount = () => void send({ kind: "state" }).then(state => { if (state === "recording") document.documentElement.append(host); });
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", mount); else mount();
}
