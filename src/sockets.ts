// Live connections (WebSockets). after: the message came once this answer was asked for. ms: how long after the one before.
export type Message = { from: "app" | "server"; text: string; binary?: true; after?: number; ms?: number };
export type Socket = { url: string; messages: Message[]; closed?: true };

// Tools for telling whether two questions are the same. They run in a page, so they can use nothing from outside themselves.
// everything gives all the text that was recorded.
export function matcher(everything: () => string) {
  let known: string | null = null;
  // Something the app just made up, such as the id of a message, differs every time and means nothing.
  const madeUp = (text: string) => {
    if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$|^\d{4}-\d\d-\d\dT[\d:.]+|^\d{12,}$|^(?=.*\d)(?=.*[a-z])[\w-]{20,}$/i.test(text)) return false;
    known ??= everything();
    return !known.includes(text);
  };
  const cleaned = (text: string) => /removed-by-torinao|torinao-[a-z]{10}|person\d+(@|%40)example\.com/.test(text);
  // Returns the words that differ, or null when these are different questions altogether.
  const differ = (then: unknown, ask: unknown): string[] | null => {
    if (then === ask) return [];
    if (typeof then === "string" && typeof ask === "string") return cleaned(then) || madeUp(ask) ? [] : [then];
    if (typeof then === "number" && typeof ask === "number") return then > 1e11 && ask > 1e11 ? [] : [String(then)];
    if (!then || !ask || typeof then !== "object" || typeof ask !== "object" || Array.isArray(then) !== Array.isArray(ask)) return null;
    const a = then as Record<string, unknown>, b = ask as Record<string, unknown>, words: string[] = [];
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const part = differ(a[key], b[key]);
      if (part === null || part.length && key === "operationName") return null;
      words.push(...part);
    }
    return words;
  };
  const read = (text: string | undefined): unknown => {
    if (text === undefined) return undefined;
    try { return JSON.parse(text); } catch { return /^[^\s=]+=/.test(text) ? Object.fromEntries(new URLSearchParams(text)) : text; }
  };
  const samePath = (then: string, ask: string) => {
    const a = then.split("/"), b = ask.split("/");
    return a.length === b.length && a.every((part, i) => part === b[i] || cleaned(part));
  };
  return { cleaned, differ, read, samePath };
}
export type Matcher = ReturnType<typeof matcher>;

type Options = {
  // Which answers that changed something the visitor has asked for so far.
  after: number;
  // Lets messages come as slowly as they did. Without it they all come at once, so a film is the same every time.
  pace: boolean;
  // Connections to the app's own address that were not recorded are real ones, such as those of a dev server.
  own: boolean;
  missing: (what: string, instead: string[]) => void;
};
// Stands in for WebSocket in a page. Returns a function that tells it which answer was just asked for.
export function fakeSockets(saved: Socket[], { differ, samePath }: Matcher, options: Options): (answer: number) => void {
  const Real = window.WebSocket, used = new Set<number>(), open = new Set<Fake>(), pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms)); let after = options.after;
  // Socket.IO puts numbers in front of its JSON: what kind of message it is, and which answer belongs to which question.
  const split = (text: string) => { const [, kind, ack, room, rest] = /^(\d{1,2}?)(\d*)(\/[^,[{]*,)?([[{][\s\S]*)$/.exec(text) ?? []; return rest === undefined ? null : /^4[2356]/.test(kind + ack) ? { kind: (kind + ack).slice(0, 2), ack: (kind + ack).slice(2), room: room ?? "", rest } : { kind: kind + ack, ack: "", room: room ?? "", rest }; };
  const json = (text: string): unknown => { try { return JSON.parse(text); } catch { return undefined; } };
  // Numbers for "this answers that" are different every time. They are taken out to compare, and put right in the reply.
  const ID = /^(id|ref|join_ref|nonce|seq|(msg|message|request|req|correlation|call)_?id)$/i;
  const without = (value: unknown, ids: unknown[]): unknown => Array.isArray(value) ? value.map(item => without(item, ids)) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([key, item]) => { const id = ID.test(key) && typeof item !== "object"; if (id) ids.push(item); return !id; }).map(([key, item]) => [key, without(item, ids)])) : value;
  const parts = (text: string) => { const io = split(text), value = json(io?.rest ?? text), ids: unknown[] = io?.ack ? [io.ack] : []; return { shape: { kind: io ? io.kind + io.room : "", value: value === undefined ? text : without(value, ids) }, ids }; };
  const same = (then: string, now: string): { words: string[] | null; ids: [unknown, unknown][] } => { const a = parts(then), b = parts(now); return { words: a.shape.kind !== b.shape.kind ? null : differ(a.shape.value, b.shape.value), ids: a.ids.length === b.ids.length ? a.ids.map((id, i): [unknown, unknown] => [id, b.ids[i]]) : [] }; };
  const beat = (text: string) => /^(2|3|ping|pong)$/i.test(text) || text.length < 200 && /"(type|event|op|action|method|kind)":"(ping|pong|heartbeat|keep_?alive|ka)"/i.test(text);

  class Fake extends EventTarget {
    static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3; CONNECTING = 0; OPEN = 1; CLOSING = 2; CLOSED = 3;
    readyState = 0; bufferedAmount = 0; extensions = ""; protocol = ""; binaryType = "blob"; url = "";
    onopen: unknown; onmessage: unknown; onclose: unknown; onerror: unknown;
    private all: Message[] = []; private beats: Message[] = []; private asked = new Set<number>(); private names = new Map<unknown, unknown>(); private busy = false; private again = false; private ends = false;
    // Where the server goes on talking: at the start, and after each thing the app has asked.
    private threads = [0];
    constructor(address: string | URL, protocols?: string | string[]) {
      super();
      const url = new URL(address, location.href); url.protocol = url.protocol.replace("http", "ws"); this.url = url.href; this.protocol = [protocols ?? ""].flat()[0] ?? "";
      const fits = saved.flatMap((socket, i) => samePath(new URL(socket.url).pathname, url.pathname) ? [i] : []), near = fits.filter(i => new URL(saved[i].url).host === url.host), list = near.length ? near : fits;
      const found = list.find(i => !used.has(i)) ?? list.at(-1);
      if (found === undefined) {
        if (options.own && url.host === location.host) return new Real(address, protocols) as unknown as Fake;
        options.missing(url.pathname, []); return; // It never opens, which is what an app sees on a slow network.
      }
      const again = used.has(found); used.add(found); this.ends = Boolean(saved[found].closed) && !again;
      for (const message of saved[found].messages) (message.binary || !beat(message.text) ? this.all : this.beats).push(message);
      open.add(this);
      void Promise.resolve().then(async () => { if (options.pace) await pause(60); if (this.readyState) return; this.readyState = 1; this.tell(new Event("open")); this.go(); });
    }
    private tell(event: Event) { const own = (this as unknown as Record<string, unknown>)[`on${event.type}`]; this.dispatchEvent(event); if (typeof own === "function") own.call(this, event); }
    private say(message: Message) {
      let data: unknown = message.text;
      if (message.binary) { const bytes = Uint8Array.from(atob(message.text), letter => letter.charCodeAt(0)); data = this.binaryType === "arraybuffer" ? bytes.buffer : new Blob([bytes]); }
      else {
        const io = split(message.text), value = json(io?.rest ?? message.text);
        const put = (value: unknown): unknown => Array.isArray(value) ? value.map(put) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, ID.test(key) && this.names.has(item) ? this.names.get(item) : put(item)])) : value;
        if (value !== undefined && typeof value === "object") {
          // Socket.IO says at the start how soon it counts as broken when nobody says anything.
          const next = io?.kind === "0" && value && "pingInterval" in value ? { ...value, pingInterval: 1e9 } : put(value);
          data = io ? io.kind + io.room + (io.ack && this.names.has(io.ack) ? this.names.get(io.ack) : io.ack) + JSON.stringify(next) : JSON.stringify(next);
        }
      }
      this.tell(new MessageEvent("message", { data, origin: new URL(this.url).origin }));
    }
    // Says everything the server said up to the point where it waited for the app, or for something the visitor has not done.
    go() { if (this.busy) { this.again = true; return; } this.busy = true; void this.run().finally(() => { this.busy = false; if (this.again) { this.again = false; this.go(); } }); }
    private async run() {
      for (const start of [...this.threads]) {
        let i = start, waits = false;
        for (; i < this.all.length && this.all[i].from === "server" && !waits; i++) {
          const message = this.all[i]; if (message.after !== undefined && message.after > after) { waits = true; break; }
          if (options.pace) await pause(Math.min(message.ms ?? 0, 1200)); if (this.readyState !== 1) return;
          this.say(message);
        }
        const at = this.threads.indexOf(start); if (waits) this.threads[at] = i; else this.threads.splice(at, 1);
        if (this.ends && i === this.all.length) return this.over();
      }
    }
    private over() { this.readyState = 3; open.delete(this); this.tell(new CloseEvent("close", { code: 1000, wasClean: true })); }
    send(data: string | ArrayBufferLike | Blob | ArrayBufferView) {
      if (this.readyState === 0) throw new DOMException("Still in CONNECTING state.", "InvalidStateError");
      if (this.readyState !== 1) return;
      const text = typeof data === "string" ? data : null;
      if (text !== null && beat(text)) {
        const i = this.beats.findIndex(message => message.from === "app" && same(message.text, text).words?.length === 0), reply = i < 0 ? undefined : this.beats.slice(i + 1).find(message => message.from === "server");
        if (reply) { for (const [then, now] of same(this.beats[i].text, text).ids) this.names.set(then, now); void Promise.resolve().then(() => { if (this.readyState === 1) this.say(reply); }); }
        return;
      }
      let instead: string[] = [], least = Infinity;
      const fits = (i: number) => {
        const message = this.all[i]; if (message.from !== "app" || this.asked.has(i)) return false;
        if (text === null || message.binary) return text === null && Boolean(message.binary);
        const { words, ids } = same(message.text, text);
        if (words?.length === 0) { for (const [then, now] of ids) this.names.set(then, now); return true; }
        if (words && words.length <= least) { if (words.length < least) instead = []; least = words.length; instead.push(...words); }
        return false;
      };
      // The app may ask two things in another order than before, so the next question is only tried first.
      const order = [...this.all.keys()], next = Math.max(-1, ...this.asked), found = [...order.filter(i => i > next), ...order.filter(i => i < next)].find(fits);
      if (found === undefined) return options.missing(new URL(this.url).pathname, [...new Set(instead)]);
      this.asked.add(found); this.threads.push(found + 1); this.go();
    }
    close() { if (this.readyState > 1) return; this.readyState = 2; void Promise.resolve().then(() => this.over()); }
  }
  window.WebSocket = Fake as unknown as typeof WebSocket;
  return answer => { after = Math.max(after, answer); for (const socket of open) socket.go(); };
}
