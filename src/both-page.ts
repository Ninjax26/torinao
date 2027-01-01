// Everything here runs in the reader's browser, inside the page that shows two versions of an app next to each other.
// That page has to work where GitHub shows it: in a frame with no network, no storage, no address of its own and no
// forms. Like demo-page.ts, each function is written into the page as text, so it can use nothing from outside itself.

// A built file: its type, which of the shared texts it is, and whether that is base64.
export type BuiltFile = [type: string, text: number, base64: 0 | 1];
// plain: an ordinary script. joined: one that also holds the parts it imports. module: that, and strict, and after the page.
export type Kind = "plain" | "joined" | "module";
export type Side = { label: string; origin: string; base: string; start: string; files: Record<string, BuiltFile>; pages: Record<string, number>; scripts: { text: number; kind: Kind; src?: string }[]; demo: number };
export type BothData = { texts: string[]; sides: Side[]; width: number };
export type FrameInput = Omit<Side, "files" | "demo"> & { files: Record<string, [type: string, text: string, base64: 0 | 1]>; code: string[]; url: string; kept: [string, string][] | null };
export type Box = { home: string; show: (path: string) => string | null };

// Gives the app what it expects of a browser: an address, a history, its files, forms and links.
export function boxed(input: FrameInput): Box {
  const real = window as any, outside = window.parent, FOR = "torinao";
  const tell = (message: object) => { if (outside !== real) outside.postMessage({ [FOR]: 1, ...message }, "*"); };
  let url = new URL(input.url);
  const home = new URL(input.base, input.origin).href;

  // ---- The address. A page in this frame has none, and routers read it to find out what to show.
  const kept = new Map(input.kept ?? []);
  const entries: { url: URL; state: unknown }[] = [{ url, state: null }]; let place = 0;
  const same = (a: URL, b: URL) => a.href.split("#")[0] === b.href.split("#")[0];
  const arrive = () => tell({ at: url.pathname + url.search + url.hash });
  const move = (to: number) => {
    const from = url; place = to; url = entries[to].url; arrive();
    real.dispatchEvent(new PopStateEvent("popstate", { state: entries[to].state }));
    if (same(from, url) && from.hash !== url.hash) real.dispatchEvent(new HashChangeEvent("hashchange", { oldURL: from.href, newURL: url.href }));
  };
  const go = (next: string | URL, replace = false) => {
    const to = new URL(next, url);
    if (/^(javascript|mailto|tel|blob|data):/.test(to.protocol)) return;
    if (to.origin !== url.origin) return tell({ away: to.href });
    if (same(to, url) && to.hash) { if (to.hash === url.hash) return; if (!replace) entries.length = place + 1; entries[replace ? place : place + 1] = { url: to, state: null }; return move(replace ? place : place + 1); }
    tell({ open: to.href, kept: [...kept] });
  };
  const address: any = {};
  for (const part of ["protocol", "host", "hostname", "port", "pathname", "search", "hash"] as const) Object.defineProperty(address, part, { enumerable: true, get: () => url[part], set: (value: string) => { const to = new URL(url); to[part] = value; go(to); } });
  Object.defineProperties(address, {
    href: { enumerable: true, get: () => url.href, set: (value: string) => go(value) }, origin: { enumerable: true, get: () => url.origin },
    ancestorOrigins: { get: () => ({ length: 0, contains: () => false, item: () => null }) },
    assign: { value: (to: string) => go(to) }, replace: { value: (to: string) => go(to, true) }, reload: { value: () => tell({ open: url.href, kept: [...kept] }) }, toString: { value: () => url.href }, valueOf: { value: () => address },
  });
  const write = (state: unknown, to: string | URL | null | undefined, at: number) => {
    const next = to === undefined || to === null ? url : new URL(to, url);
    if (next.origin !== url.origin) throw new DOMException("The address belongs to another site.", "SecurityError");
    entries.length = at; entries[at] = { url: next, state: structuredClone(state) }; place = at; url = next; arrive();
  };
  const past: any = {
    scrollRestoration: "auto", pushState: (state: unknown, _: string, to?: string) => write(state, to, place + 1), replaceState: (state: unknown, _: string, to?: string) => { const later = entries.slice(place + 1); write(state, to, place); entries.push(...later); },
    go: (by = 0) => { if (!by) return address.reload(); setTimeout(() => { if (entries[place + by]) move(place + by); }); }, back: () => past.go(-1), forward: () => past.go(1),
  };
  Object.defineProperties(past, { length: { get: () => entries.length }, state: { get: () => entries[place].state } });

  // ---- The window the app sees: the real one, with that address in it. Its scripts are run with this one.
  const bound = new WeakMap<object, unknown>(), own: Record<string, unknown> = { location: address, history: past, opener: null };
  const frame: any = new Proxy(real, {
    get: (_, key) => {
      if (typeof key === "string" && Object.hasOwn(own, key)) return own[key];
      let value: any; try { value = real[key]; } catch { return undefined; }
      // The browser's own functions insist on being called on the real window.
      if (typeof value !== "function" || value.prototype || !/\[native code\]/.test(Function.prototype.toString.call(value))) return value;
      if (!bound.has(value)) bound.set(value, Object.assign(value.bind(real), value));
      return bound.get(value);
    },
    set: (_, key, value) => { if (key === "location") go(String(value)); else if (typeof key !== "string" || !Object.hasOwn(own, key)) real[key] = value; return true; },
  });
  for (const name of ["window", "self", "globalThis", "top", "parent", "frames"]) own[name] = frame;
  const scope = Object.assign(Object.create(null), own);
  Object.defineProperty(scope, "location", { get: () => address, set: value => go(String(value)) });
  real.__torinao = { scope, list: [frame, frame, frame, address, past, frame, frame], run, style, late };

  const say = (target: object, name: string, get: () => unknown) => { try { Object.defineProperty(target, name, { configurable: true, get, set: () => {} }); } catch { /* it stays as it is */ } };
  let current: unknown = null;
  const script = Object.getOwnPropertyDescriptor(Document.prototype, "currentScript")!;
  say(document, "defaultView", () => frame); say(document, "currentScript", () => current ?? script.get!.call(document)); say(document, "referrer", () => "");
  for (const name of ["URL", "documentURI", "baseURI"]) say(document, name, () => url.href);
  // Not available in this frame. Apps look whether they are there.
  for (const name of ["caches", "indexedDB", "cookieStore"]) say(real, name, () => undefined);
  say(navigator, "serviceWorker", () => undefined);
  // The demo keeps its place here, so that it goes on when the app opens another page.
  Object.defineProperty(real, "sessionStorage", { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) } });

  // ---- The app's files came along with the page.
  const fileAt = (path: string): string | undefined => { let name = path; try { name = decodeURIComponent(path); } catch { /* as it is */ } name = name.replace(/\/$/, ""); return [name, `${name}.html`, name ? `${name}/index.html` : "index.html"].find(item => Object.hasOwn(input.files, item)); };
  const inside = (address: string): string | undefined => { let to: URL; try { to = new URL(address, url); } catch { return undefined; } return to.href.startsWith(home) ? fileAt(new URL(to.pathname, to).href.slice(home.length)) : undefined; };
  const bytes = (name: string) => { const [, text, base64] = input.files[name]; return base64 ? Uint8Array.from(atob(text), letter => letter.charCodeAt(0)) : new TextEncoder().encode(text); };
  const shown = new Map<string, string>();
  const show = (path: string): string | null => {
    const name = fileAt(path); if (!name) return null;
    if (!shown.has(name)) shown.set(name, URL.createObjectURL(new Blob([bytes(name)], { type: input.files[name][0] })));
    return shown.get(name)!;
  };
  const RealRequest = Request;
  real.Request = class extends RealRequest { constructor(to: RequestInfo | URL, init?: RequestInit) { super(to instanceof RealRequest ? to : new URL(String(to), url).href, init); } };
  real.fetch = async (to: RequestInfo | URL) => {
    const address = to instanceof RealRequest ? to.url : new URL(String(to), url).href, data = /^data:([^,;]*)([^,]*),(.*)$/s.exec(address);
    if (data) return new Response(/;base64/.test(data[2]) ? Uint8Array.from(atob(data[3]), letter => letter.charCodeAt(0)) : decodeURIComponent(data[3]), { headers: { "content-type": data[1] } });
    const name = inside(address);
    return name ? new Response(bytes(name), { headers: { "content-type": input.files[name][0] } }) : new Response("Not found", { status: 404 });
  };

  // ---- Scripts and styles. Only what is written into the page may run, so files are run from there too.
  const add = Node.prototype.appendChild, before = Node.prototype.insertBefore;
  function execute(code: string, kind: Kind, as: unknown) {
    const element = document.createElement("script"), was = current;
    element.textContent = kind !== "plain" ? `(async function(window,self,globalThis,location,history,top,parent){${kind === "module" ? '"use strict";' : ""}{${code}\n}}).apply(undefined,__torinao.list).catch(function(e){setTimeout(function(){throw e})})` : `with(__torinao.scope){${code}\n}`;
    current = as; try { add.call(document.head ?? document.documentElement, element); } finally { current = was; element.remove(); }
  }
  const waiting: [number, HTMLScriptElement][] = [];
  function run(index: number, wait = false) {
    const here = script.get!.call(document) as HTMLScriptElement, { kind, src } = input.scripts[index];
    if (src) here.setAttribute("src", src);
    if (kind === "module" || wait) waiting.push([index, here]); else execute(input.code[index], kind, here);
  }
  function late() { for (const [index, here] of waiting.splice(0)) { const { kind } = input.scripts[index]; execute(input.code[index], kind, kind === "module" ? null : here); } }
  const styled = (name: string, media: string) => { const style = document.createElement("style"); style.textContent = new TextDecoder().decode(bytes(name)); if (media) style.media = media; return style; };
  function style(address: string, media = "") { const name = inside(address), here = script.get!.call(document) as HTMLScriptElement; if (name) here.replaceWith(styled(name, media)); }
  // Bundlers load the rest of an app when it is needed, by adding a script or a style.
  const load = (parent: Node, node: Node, next: Node | null): boolean => {
    const done = (kind: string) => setTimeout(() => node.dispatchEvent(new Event(kind)));
    if (node instanceof HTMLScriptElement && node.getAttribute("src") && !/^text\/torinao/.test(node.type)) {
      const name = inside(node.getAttribute("src")!); node.type = "text/torinao"; before.call(parent, node, next);
      if (!name) { console.info(`Torinao: ${node.getAttribute("src")} is not in this page.`); done("error"); return true; }
      setTimeout(() => { execute(new TextDecoder().decode(bytes(name)), "plain", node); node.dispatchEvent(new Event("load")); }); return true;
    }
    if (node instanceof HTMLLinkElement && /\b(stylesheet|preload|modulepreload|prefetch|manifest|icon)\b/.test(node.rel)) {
      const name = /stylesheet/.test(node.rel) ? inside(node.getAttribute("href") ?? "") : undefined;
      if (name) before.call(parent, styled(name, node.media), next);
      // It has to be on the page, because the app may take it away again. With this rel, the browser leaves it alone.
      node.rel = `torinao-${node.rel}`; before.call(parent, node, next); done("load"); return true;
    }
    return false;
  };
  Node.prototype.appendChild = function <T extends Node>(node: T): T { return load(this, node, null) ? node : add.call(this, node) as T; };
  Node.prototype.insertBefore = function <T extends Node>(node: T, next: Node | null): T { return load(this, node, next) ? node : before.call(this, node, next) as T; };
  const append = Element.prototype.append;
  Element.prototype.append = function (...items) { for (const item of items) if (!(item instanceof Node) || !load(this, item, null)) append.call(this, item); };

  // ---- Links, forms and questions, which this frame would not let through.
  for (const part of ["href", "protocol", "host", "hostname", "port", "pathname", "search", "hash", "origin"] as const) {
    const old = Object.getOwnPropertyDescriptor(HTMLAnchorElement.prototype, part)!;
    Object.defineProperty(HTMLAnchorElement.prototype, part, { ...old, get(this: HTMLAnchorElement) { const raw = this.getAttribute("href"); if (raw === null) return ""; try { return new URL(raw, url)[part]; } catch { return part === "href" ? raw : ""; } } });
  }
  for (const [kind, name] of [[HTMLScriptElement, "src"], [HTMLLinkElement, "href"], [HTMLFormElement, "action"]] as const) {
    const old = Object.getOwnPropertyDescriptor(kind.prototype, name)!;
    Object.defineProperty(kind.prototype, name, { ...old, get(this: Element) { const raw = this.getAttribute(name); if (raw === null) return name === "action" ? url.href : ""; try { return new URL(raw, url).href; } catch { return raw; } } });
  }
  const submit = (form: HTMLFormElement, submitter: HTMLElement | null = null) => {
    if (!form.noValidate && !(submitter as HTMLButtonElement | null)?.formNoValidate && !form.reportValidity()) return;
    if (!form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter }))) return;
    if (form.getAttribute("method")?.toLowerCase() === "dialog") return form.closest("dialog")?.close((submitter as HTMLButtonElement | null)?.value);
    if (form.method !== "get") return;
    const to = new URL(form.getAttribute("action") || url.href, url), fields = new FormData(form); to.search = "";
    for (const [name, value] of fields) if (typeof value === "string") to.searchParams.append(name, value);
    go(to);
  };
  HTMLFormElement.prototype.requestSubmit = function (submitter) { submit(this, submitter ?? null); };
  addEventListener("click", event => {
    const from = event.composedPath()[0]; if (event.defaultPrevented || !(from instanceof Element)) return;
    const button = from.closest<HTMLButtonElement>("button,input[type=submit],input[type=image]");
    if (button?.form && !button.disabled && /^(submit|image)$/.test(button.type)) { event.preventDefault(); return submit(button.form, button); }
    const link = from.closest<HTMLAnchorElement>("a[href]"); if (!link || link.closest("torinao-demo")) return;
    event.preventDefault();
    if (link.target === "_blank" || link.hasAttribute("download")) { const to = new URL(link.getAttribute("href")!, url); if (to.origin !== url.origin || link.hasAttribute("download")) return tell({ away: to.href }); }
    go(link.getAttribute("href")!);
  });
  // Without a button there is no click when Enter is pressed.
  addEventListener("keydown", event => { const field = event.target; if (event.key === "Enter" && event.isTrusted && !event.defaultPrevented && field instanceof HTMLInputElement && field.form && ![...field.form.elements].some(item => /^(submit|image)$/.test((item as HTMLInputElement).type))) submit(field.form); });
  Object.assign(real, { confirm: () => true, alert: () => {}, prompt: (_: string, value = "") => value, print: () => {}, open: (to?: string | URL) => { if (to) tell({ away: new URL(to, url).href }); return null; } });

  // ---- What someone does here also happens in the other version. Things are found by their words and never by their
  // place, because the place is what a new design changes. If there is no such thing, nothing is pressed there.
  type What = { role: string; name: string; nth: number; of: number; row: string; tag: string };
  const PRESSED = "a[href],button,summary,input,select,textarea,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=switch],[role=combobox],[contenteditable=''],[contenteditable=true]";
  const tidy = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const loose = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const seen = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const roleOf = (el: Element) => {
    const role = el.getAttribute("role"); if (role) return role;
    if (el instanceof HTMLInputElement) return /^(checkbox|radio|file|range|color)$/.test(el.type) ? el.type : /^(submit|button|reset|image)$/.test(el.type) ? "button" : "field";
    return el.tagName === "A" ? "link" : /^(BUTTON|SUMMARY)$/.test(el.tagName) ? "button" : el.tagName === "SELECT" ? "select" : el.tagName === "TEXTAREA" || (el as HTMLElement).isContentEditable ? "field" : "";
  };
  const labelOf = (label: Element) => { const copy = label.cloneNode(true) as Element; for (const item of copy.querySelectorAll("input,select,textarea,button")) item.remove(); return tidy(copy.textContent); };
  const nameOf = (el: Element): string => {
    const by = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).map(id => id && document.getElementById(id)?.textContent).filter(Boolean).join(" ");
    if (tidy(by)) return tidy(by); if (tidy(el.getAttribute("aria-label"))) return tidy(el.getAttribute("aria-label"));
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) { const field = el as HTMLInputElement; return roleOf(el) === "button" ? tidy(field.value) : [...field.labels ?? []].map(labelOf).find(Boolean) ?? tidy(field.placeholder || field.title || field.name); }
    return tidy((el as HTMLElement).innerText) || tidy([...el.querySelectorAll("img[alt],svg[aria-label],title")].map(item => item.getAttribute("alt") ?? item.getAttribute("aria-label") ?? item.textContent).join(" ")) || tidy(el.getAttribute("title"));
  };
  const rowOf = (el: Element) => tidy((el.parentElement?.closest("li,tr,article,[role=row],[role=listitem]") as HTMLElement | null)?.innerText);
  const all = (role: string, tag: string) => [...document.querySelectorAll(role ? PRESSED : tag)].filter(el => (!role || roleOf(el) === role) && seen(el));
  const describe = (el: Element): What => { const role = el.matches(PRESSED) ? roleOf(el) : "", tag = el.tagName.toLowerCase(), name = nameOf(el), alike = all(role, tag).filter(item => nameOf(item) === name); return { role, name, tag, nth: alike.indexOf(el), of: alike.length, row: rowOf(el) }; };
  const look = (what: What): Element | string => {
    const some = all(what.role, what.tag); let found = some.filter(el => nameOf(el) === what.name);
    if (!found.length && what.name) found = [...document.querySelectorAll(PRESSED)].filter(el => seen(el) && nameOf(el) === what.name);
    if (!found.length && loose(what.name)) found = some.filter(el => loose(nameOf(el)) === loose(what.name));
    if (!found.length) return what.name ? `there is no “${what.name}”` : "there is no such thing without a name";
    if (found.length === 1 && what.of === 1) return found[0];
    const row = what.row ? found.filter(el => rowOf(el) === what.row) : []; if (row.length === 1) return row[0];
    if (found.length === what.of) return found[what.nth];
    return `there are ${found.length} called “${what.name}”, and ${what.of} here`;
  };
  // The thing that reacts may be a plain box. Then the pointer shows how far it goes.
  const reacts = (from: Element): Element | null => {
    const known = from.closest(PRESSED); if (known) return known;
    if (getComputedStyle(from).cursor !== "pointer") return null;
    let el = from; while (el.parentElement && getComputedStyle(el.parentElement).cursor === "pointer") el = el.parentElement;
    return el;
  };
  const origin = (event: Event) => { const from = event.composedPath()[0]; return from instanceof Element && !from.closest("torinao-demo") ? from : null; };
  // Some menus open as soon as the button goes down, and then lie on top of everything, so the click ends somewhere else.
  // Others close as soon as it goes up, and then there is no click at all.
  let down: { el: Element; what: What; at: number } | null = null, told = -Infinity;
  addEventListener("pointerdown", event => { const from = origin(event), el = from && reacts(from); if (event.isTrusted) down = el ? { el, what: describe(el), at: event.timeStamp } : null; }, true);
  addEventListener("pointerup", event => {
    const from = origin(event), began = down; if (!event.isTrusted || !began || !from || reacts(from) !== began.el) return;
    setTimeout(() => { if (down !== began || began.el.isConnected) return; down = null; told = performance.now(); tell({ act: { kind: "click", what: began.what } }); }, 60);
  }, true);
  addEventListener("click", event => {
    const from = origin(event), began = down; down = null; if (!event.isTrusted || !from || performance.now() - told < 500) return;
    // A label passes the click on to its field, and that one is told.
    const label = from.closest("label"); if (label?.control && from !== label.control && !label.control.contains(from) && !from.closest("a,button")) return;
    const el = reacts(from); tell({ act: el ? { kind: "click", what: describe(el) } : began && event.timeStamp - began.at < 1500 ? { kind: "click", what: began.what } : { kind: "outside" } });
  }, true);
  addEventListener("input", event => {
    const el = origin(event); if (!event.isTrusted || !el) return;
    if (el instanceof HTMLSelectElement) tell({ act: { kind: "choose", what: describe(el), value: el.selectedOptions[0]?.label ?? "" } });
    else if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement && !/^(checkbox|radio|file)$/.test(el.type)) tell({ act: { kind: "type", what: describe(el), value: el.value } });
    else if (el instanceof HTMLInputElement && el.type === "file") tell({ missed: "A file has to be chosen in each version." });
    else if ((el as HTMLElement).isContentEditable) tell({ act: { kind: "write", what: describe(el.closest("[contenteditable]")!), value: (el as HTMLElement).innerText } });
  }, true);
  addEventListener("keydown", event => {
    const el = origin(event); if (!event.isTrusted || !el || !(/^(Enter|Escape|Arrow|Tab|Home|End|Page)/.test(event.key) || event.ctrlKey || event.metaKey)) return;
    const { key, code, ctrlKey, metaKey, shiftKey, altKey } = event;
    tell({ act: { kind: "key", what: el.matches(PRESSED) ? describe(el) : null, key: { key, code, ctrlKey, metaKey, shiftKey, altKey } } });
  }, true);

  // The version that follows must not take the keyboard away from the one that is used: menus there would close at once.
  // So it only tells the app that something has the focus, until someone uses this version themselves.
  let following = false, held: HTMLElement | null = null;
  const focus = HTMLElement.prototype.focus, blur = HTMLElement.prototype.blur, active = Object.getOwnPropertyDescriptor(Document.prototype, "activeElement")!;
  const hold = (next: HTMLElement | null) => {
    const last = held; if (last === next) return; held = next;
    const send = (el: HTMLElement | null, other: HTMLElement | null, kinds: string[]) => { if (el?.isConnected) for (const kind of kinds) el.dispatchEvent(new FocusEvent(kind, { bubbles: /in|out/.test(kind), composed: true, relatedTarget: other })); };
    send(last, next, ["blur", "focusout"]); send(next, last, ["focus", "focusin"]);
  };
  HTMLElement.prototype.focus = function (options) { if (!following) return focus.call(this, options); if (this.matches("a[href],button,input,select,textarea,summary,iframe,[tabindex],[contenteditable]") && !(this as HTMLButtonElement).disabled) hold(this); };
  HTMLElement.prototype.blur = function () { if (!following) return blur.call(this); if (held === this) hold(null); };
  say(document, "activeElement", () => following ? held?.isConnected ? held : document.body : active.get!.call(document)); document.hasFocus = () => true;
  for (const kind of ["pointerdown", "keydown"]) addEventListener(kind, event => { if (!event.isTrusted || !following) return; following = false; const last = held; held = null; if (last?.isConnected) focus.call(last, { preventScroll: true }); }, true);

  // There is no real pointer to hold on to here.
  const capture = Element.prototype.setPointerCapture; Element.prototype.setPointerCapture = function (id) { try { capture.call(this, id); } catch { /* the app goes on without */ } };

  // again finds the same thing once more, for when the page draws it anew while it is held down.
  const press = async (el: HTMLElement, again: () => Element | string = () => el, tries = 4): Promise<void> => {
    const { left, top, width, height } = el.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, button: 0, clientX: left + width / 2, clientY: top + height / 2 };
    for (const kind of ["pointermove", "mousemove", "pointerdown", "mousedown", "pointerup", "mouseup"]) {
      // A finger needs a moment too, and some lists only then know that they were opened.
      if (kind === "pointerup") {
        await new Promise(done => setTimeout(done, 50));
        if (!el.isConnected && tries) { const next = again(); if (typeof next !== "string" && next.isConnected) return await press(next as HTMLElement, again, tries - 1); }
      }
      const go = el.dispatchEvent(new (/^p/.test(kind) ? PointerEvent : MouseEvent)(kind, { ...at, pointerType: "mouse", isPrimary: true, buttons: /down/.test(kind) ? 1 : 0 } as PointerEventInit));
      if (kind === "mousedown" && go) { const able = el.closest<HTMLElement>("a[href],button,input,select,textarea,summary,[tabindex],[contenteditable]"); if (able) able.focus(); else hold(null); }
    }
    el.click();
  };
  const enter = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    // React only notices a value that was set past it.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" })); el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  // Scrolls only inside this version. The browser's own way may also move the page around it.
  const bring = (el: Element, middle = false) => {
    for (let box = el.parentElement; box; box = box.parentElement) {
      const top = box === document.documentElement || box === document.body && !/auto|scroll/.test(getComputedStyle(box).overflowY), page = document.scrollingElement;
      if (top && (box === document.body || !page)) continue;
      const pane = top ? page! : box; if (!top && !/auto|scroll/.test(getComputedStyle(box).overflowY) || pane.scrollHeight <= pane.clientHeight) continue;
      const { top: from, bottom: to, height } = el.getBoundingClientRect(), start = top ? 0 : box.getBoundingClientRect().top, size = top ? real.innerHeight : box.clientHeight;
      if (from >= start && to <= start + size) continue;
      pane.scrollTop += middle || height > size ? from - start - Math.max(8, (size - height) / 2) : from < start ? from - start - 8 : to - start - size + 8;
    }
  };
  // The words on the page, and which of them someone can see without scrolling.
  const words = () => {
    const found = new Map<string, Element>(), near = new Set<string>(), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let i = 0; i < 4000 && walk.nextNode(); i++) {
      const text = tidy(walk.currentNode.textContent), el = walk.currentNode.parentElement; if (!text || !el || /^(SCRIPT|STYLE)$/.test(el.tagName) || !seen(el)) continue;
      if (!found.has(text)) found.set(text, el); const { top, bottom } = el.getBoundingClientRect(); if (bottom > 0 && top < real.innerHeight) near.add(text);
    }
    return { found, near };
  };
  // What a click changed may be further down in this version, where nobody would notice it.
  const reveal = async (before: ReturnType<typeof words>) => {
    let moved = performance.now(); const began = moved, watch = new MutationObserver(() => { moved = performance.now(); });
    watch.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    while (performance.now() - began < 1500 && performance.now() - Math.max(moved, began + 250) < 120) await new Promise(done => setTimeout(done, 40));
    watch.disconnect(); if (!following) return;
    const now = words(), fresh = [...now.found].filter(([text]) => !before.found.has(text));
    if (!fresh.length || fresh.some(([text]) => now.near.has(text)) || [...before.near].some(text => !now.found.has(text))) return;
    const el = fresh[0][1]; bring(el.closest("li,tr,article,[role=row],[role=listitem]") ?? el, true);
  };
  const follow = async (act: any) => {
    following = true; const before = /^(click|choose|key)$/.test(act.kind) ? words() : null;
    await copy(act); if (before) void reveal(before);
  };
  const copy = async (act: any) => {
    if (act.kind === "outside") return await press(document.body);
    let found: Element | string = document.activeElement ?? document.body;
    // This version may need a moment longer to get there.
    if (act.what) for (const end = performance.now() + 2000; typeof (found = look(act.what)) === "string" && performance.now() < end;) await new Promise(done => setTimeout(done, 80));
    // A key only matters where the app listens for it, so it is no loss.
    if (typeof found === "string") { if (act.kind !== "key") tell({ missed: found, lost: act.what.name }); return; }
    const el = found as HTMLElement;
    if ((el as HTMLButtonElement).disabled && act.kind !== "key") return tell({ missed: `“${act.what.name}” cannot be used`, lost: act.what.name });
    if (act.kind !== "key") bring(el);
    if (act.kind === "click") await press(el, () => look(act.what));
    else if (act.kind === "type") { if (/^(INPUT|TEXTAREA)$/.test(el.tagName)) enter(el as HTMLInputElement, act.value); }
    else if (act.kind === "write") { el.textContent = act.value; el.dispatchEvent(new InputEvent("input", { bubbles: true })); }
    else if (act.kind === "choose") { const list = el as HTMLSelectElement, option = [...list.options ?? []].find(({ label }) => label === act.value); if (!option) return tell({ missed: `“${act.what.name}” has no “${act.value}”`, lost: act.value }); list.value = option.value; for (const kind of ["input", "change"]) list.dispatchEvent(new Event(kind, { bubbles: true })); }
    else if (act.kind === "key") for (const kind of ["keydown", "keyup"]) el.dispatchEvent(new KeyboardEvent(kind, { bubbles: true, cancelable: true, composed: true, ...act.key }));
  };
  let queue = Promise.resolve();
  addEventListener("message", event => { if (event.source !== outside || outside === real || event.data?.[FOR] !== 1) return; event.stopImmediatePropagation(); queue = queue.then(() => follow(event.data.act)).catch(error => console.warn(error)); }, true);
  addEventListener("load", () => { arrive(); tell({ ready: 1 }); });
  return { home, show };
}

// Draws both versions and passes on what happens in one of them to the other.
export async function shell(boxedText: string) {
  const root = document.getElementById("torinao-both")!, packed = document.getElementById("torinao-data")!.textContent!;
  const stream = new Blob([Uint8Array.from(atob(packed.trim()), letter => letter.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("gzip"));
  const data = JSON.parse(await new Response(stream).text()) as BothData;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string, text = "") => { const el = document.createElement(tag); el.className = name; el.textContent = text; return el; };
  const bar = make("div", "bar"), note = make("p", "note"), stage = make("div", "stage"); note.setAttribute("role", "status");
  const safe = (value: unknown) => JSON.stringify(value).replaceAll("<", "\\u003c");

  const panes = data.sides.map(side => {
    const pane = make("div", "pane"), head = make("div", "head"), label = make("b", "", side.label), apart = make("span", "apart"), where = make("span", "where"), room = make("div", "room"), frame = make("iframe", "");
    frame.title = side.label;
    // The app is kept apart from this page, also where there is no frame of GitHub around it.
    frame.setAttribute("sandbox", "allow-scripts"); apart.hidden = true; head.append(label, apart, where); room.append(frame); pane.append(head, room); stage.append(pane);
    const start = new URL(side.start, side.origin).href, home = new URL(side.base, side.origin).href;
    let ready = false; const held: unknown[] = [];
    const open = (address: string, kept: [string, string][] | null) => {
      ready = false; held.length = 0;
      const { files, demo, ...rest } = side, path = decodeURI(new URL(address).href.slice(home.length).split(/[?#]/)[0]).replace(/\/$/, "");
      const page = [path, `${path}.html`, path ? `${path}/index.html` : "index.html", "404.html", "index.html"].find(name => Object.hasOwn(side.pages, name))!;
      const input = { ...rest, pages: {}, url: address, kept, files: Object.fromEntries(Object.entries(files).map(([name, [type, text, base64]]) => [name, [type, data.texts[text], base64]])), code: side.scripts.map(({ text }) => data.texts[text]) };
      frame.srcdoc = `<!doctype html><script>(function(){var box=(${boxedText})(${safe(input)});(function(window,self,globalThis,location,history,top,parent,box){${data.texts[demo]}\n}).apply(undefined,__torinao.list.concat(box))})()</script>${data.texts[side.pages[page]]}`;
    };
    return { side, pane, frame, room, where, apart, begin: () => open(start, null), open, take: () => { ready = true; for (const message of held.splice(0)) frame.contentWindow!.postMessage(message, "*"); }, send: (message: unknown) => { if (ready) frame.contentWindow!.postMessage(message, "*"); else held.push(message); } };
  });

  let linked = true, view = panes.length > 1 ? "Both" : panes[0].side.label, timer = 0;
  const fit = () => {
    // First what is shown, and only then how much room each one has.
    for (const { side, pane } of panes) pane.classList.toggle("away", view !== "Both" && view !== side.label);
    stage.classList.toggle("one", view !== "Both");
    for (const { side, frame, room } of panes) {
      // The app is drawn smaller to keep the width it was recorded at, but never so small that nobody can read it. On a phone it shows
      // what it has for phones, if it has that.
      const { clientWidth, clientHeight } = room, phone = innerWidth <= 700 && Object.values(side.pages).some(page => /<meta\b[^>]*name=["']?viewport/i.test(data.texts[page]));
      const share = phone ? 1 : Math.min(1, Math.max(.6, clientWidth / data.width)); if (!clientWidth) continue;
      Object.assign(frame.style, { width: `${clientWidth / share}px`, height: `${clientHeight / share}px`, transform: `scale(${share})` });
    }
  };
  const tell = (text: string) => { note.textContent = text; note.classList.add("on"); clearTimeout(timer); timer = window.setTimeout(() => note.classList.remove("on"), 7000); };
  // Once something happened in only one of them, every later difference may come from that and not from the new version.
  const part = (pane: typeof panes[number], why: string) => { if (!pane.apart.hidden) return; pane.apart.textContent = `Out of step: ${why}`; pane.apart.hidden = false; again.classList.add("due"); };
  const views = make("div", "views"); views.setAttribute("role", "group"); views.setAttribute("aria-label", "Show");
  for (const name of panes.length > 1 ? ["Both", ...panes.map(({ side }) => side.label)] : []) {
    const button = make("button", "", name); button.type = "button"; button.setAttribute("aria-pressed", String(name === view));
    button.onclick = () => { view = name; for (const item of views.children) item.setAttribute("aria-pressed", String(item === button)); fit(); }; views.append(button);
  }
  const link = make("label", "link"), box = make("input", ""), again = make("button", "again", "Start over"), made = make("a", "made", "torinao");
  box.type = "checkbox"; box.checked = true; box.onchange = () => { linked = box.checked; }; link.append(box, "Use both at once");
  again.type = "button"; again.onclick = () => { note.classList.remove("on"); again.classList.remove("due"); for (const pane of panes) { pane.apart.hidden = true; pane.begin(); } };
  made.href = "https://github.com/Ninjax26/torinao"; made.target = "_blank"; made.rel = "noopener";
  bar.append(views, ...(panes.length > 1 ? [link] : []), again, note, made);
  root.setAttribute("role", "main"); root.replaceChildren(bar, stage);

  addEventListener("message", event => {
    const from = panes.find(({ frame }) => frame.contentWindow === event.source), message = event.data; if (!from || message?.torinao !== 1) return;
    const others = panes.filter(pane => pane !== from);
    if (message.ready) from.take();
    if (typeof message.at === "string") { from.where.textContent = message.at; from.where.title = message.at; }
    if (typeof message.open === "string") from.open(message.open, message.kept);
    if (message.away) tell(`Other sites do not open here: ${message.away}`);
    // What could not be followed is worth knowing: it is often what changed.
    if (message.missed) { console.info(`Torinao: ${from.side.label}: ${message.missed}`); tell(`${from.side.label}: ${message.missed}.`); if (message.lost !== undefined) part(from, message.lost ? `no “${message.lost}” here` : "something is missing here"); }
    if (message.act) for (const pane of others) { if (linked) pane.send({ torinao: 1, act: message.act }); else if (/^(click|type|choose|write)$/.test(message.act.kind)) part(pane, `only ${from.side.label} was used`); }
  });
  const sized = new ResizeObserver(fit); for (const { room } of panes) sized.observe(room); fit();
  for (const pane of panes) pane.begin();
}
