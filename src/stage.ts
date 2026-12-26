import type { Browser, Page, Request } from "playwright";
import type { Config, Shot, Variant } from "./config.js";

// Everything here exists for one reason: the same page must give the same picture every time.
//   - The clock is stopped at a fixed date and moved forward by hand, so timers, canvas
//     animations and "3 minutes ago" always reach the same point.
//   - Math.random gives the same numbers in the same order.
//   - CSS animations are finished or reset, and the text cursor is hidden.
const TICK = 50;

export type Stage = {
  page: Page;
  // Waits for the network, moves the page's clock forward, and waits again.
  settle(ms: number, passes?: number): Promise<void>;
  // Lets the browser draw and report what changed, such as scrolling, before the clock moves by ms.
  // Without this, the page hears about a scroll earlier in one run than in another.
  step(ms: number): Promise<void>;
  // Jumps to a time counted from the start, so waits of different lengths end at the same moment.
  jumpTo(ms: number): Promise<void>;
  // Takes the picture once two in a row are identical. Video and live data may never settle.
  take(options?: { selector?: string; fullPage?: boolean }): Promise<{ png: Buffer; steady: boolean }>;
  // Selectors under redact that have not matched anything yet.
  unredacted(): string[];
  close(): Promise<void>;
};

function css(shot: Shot): string {
  const rules: string[] = [];
  if (shot.hide.length) rules.push(`:is(${shot.hide.join(",")}) { visibility: hidden !important; }`);
  // Blurred text can sometimes be read again, so the letters are removed, not smudged.
  if (shot.redact.length) {
    const it = `:is(${shot.redact.join(",")})`;
    rules.push(`${it}, ${it} *, ${it}::before, ${it}::after, ${it} *::before, ${it} *::after, ${it}::placeholder, ${it} *::placeholder { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }`,
      `${it} { background: #8d939c !important; border-radius: 5px !important; }`,
      `${it} *, ${it}::before, ${it}::after { visibility: hidden !important; }`,
      `${it}:is(img,svg,video,canvas) { visibility: hidden !important; }`);
  }
  return rules.join("\n");
}

export async function openStage(browser: Browser, config: Config, shot: Shot, { theme, size, device }: Variant): Promise<Stage> {
  const context = await browser.newContext({
    viewport: size, deviceScaleFactor: config.scale, colorScheme: theme, hasTouch: device === "phone",
    reducedMotion: "reduce", locale: "en-US", timezoneId: "UTC", serviceWorkers: "block",
  });
  try {
    const page = await context.newPage();

    // Playwright's networkidle fires once per page load. Moving the clock can start more
    // requests after that, including data that loads after a delay, so they are counted here.
    const pending = new Set<Request>();
    let lastActivity = Date.now();
    const finished = (request: Request) => { if (pending.delete(request)) lastActivity = Date.now(); };
    page.on("request", request => {
      if (["websocket", "eventsource"].includes(request.resourceType())) return;
      pending.add(request); lastActivity = Date.now();
    });
    page.on("requestfinished", finished);
    page.on("requestfailed", finished);
    const quiet = async () => {
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline && (pending.size || Date.now() - lastActivity < 500)) await new Promise(resolve => setTimeout(resolve, 50));
    };

    const start = Date.parse(config.date) + 1000;
    await page.clock.install({ time: start - 1000 });
    await page.clock.pauseAt(start);
    const storage = Object.entries(config.localStorage).map(([key, value]) => [key, value.replaceAll("{theme}", theme)]);
    // Runs again on every page the demo visits, before that page's own code.
    await page.addInitScript(({ storage, origin, rules }) => {
      let seed = 1;
      Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      if (location.origin === origin) for (const [key, value] of storage) { try { localStorage.setItem(key, value); } catch { /* storage is blocked */ } }
      if (rules) {
        const sheet = new CSSStyleSheet(); sheet.replaceSync(rules);
        const cover = () => { if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; };
        cover();
        Object.defineProperty(window, "__torinaoCover", { value: cover });
      }
    }, { storage, origin: new URL(config.url).origin, rules: css(shot) });

    const response = await page.goto(new URL(shot.page, config.url).href, { waitUntil: "load", timeout: 45_000 });
    if (response && response.status() >= 400) throw new Error(`${shot.page} answered with ${response.status()}.`);

    // requestAnimationFrame follows the stopped clock. An observer still reports on real frames.
    const drawn = () => page.evaluate(async () => {
      for (let i = 0; i < 2; i++) await new Promise<void>(resolve => { new IntersectionObserver((_, observer) => { observer.disconnect(); resolve(); }).observe(document.documentElement); });
    });
    const step = async (ms: number) => { await drawn(); await page.clock.runFor(ms); await drawn(); };
    // Browser animations do not follow the stopped clock. They are finished before every move of the
    // clock, because the next thing often appears only after the last one has faded out.
    const finishAnimations = () => page.evaluate(() => {
      for (const animation of document.getAnimations()) {
        if (animation.playState !== "running" || animation.timeline !== document.timeline || animation.effect?.getComputedTiming().endTime === Infinity) continue;
        try { animation.finish(); } catch { /* it cannot be finished, such as one playing backwards forever */ }
      }
    });
    const settle = async (ms: number, passes = 1) => {
      // More than one pass, because the first often starts new requests.
      for (let pass = 0; pass < passes; pass++) {
        await quiet();
        await drawn();
        for (let t = 0; t < ms; t += TICK) { await finishAnimations(); await page.clock.runFor(TICK); }
      }
      await quiet();
      await finishAnimations();
      await drawn();
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].filter(img => img.loading !== "lazy" || img.complete).map(img => img.decode().catch(() => {})));
      });
    };

    const missing = new Set(shot.redact);
    const take: Stage["take"] = async ({ selector, fullPage } = {}) => {
      await page.evaluate(() => (window as unknown as { __torinaoCover?: () => void }).__torinaoCover?.());
      for (const item of missing) if (await page.evaluate(item => document.querySelector(item) !== null, item)) missing.delete(item);
      if (selector && !(await page.locator(selector).count())) throw new Error(`Nothing on ${shot.page} matches "${selector}".`);
      const shoot = () => (selector ? page.locator(selector).first() : page).screenshot({ animations: "disabled", caret: "hide", scale: "device", ...(selector ? {} : { fullPage }) });
      let previous = await shoot();
      for (let i = 0; i < 6; i++) {
        await new Promise(resolve => setTimeout(resolve, 150));
        const next = await shoot();
        if (next.equals(previous)) return { png: next, steady: true };
        previous = next;
      }
      return { png: previous, steady: false };
    };

    await settle(2000, 2);
    return { page, settle, step, take, jumpTo: ms => page.clock.pauseAt(start + ms), unredacted: () => [...missing], close: () => context.close() };
  } catch (error) { await context.close(); throw error; }
}
