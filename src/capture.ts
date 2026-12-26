import type { Browser, Request } from "playwright";
import type { Config, Shot, Variant } from "./config.js";

// Everything here exists for one reason: the same page must give the same picture every time.
//   - The clock is stopped at a fixed date and moved forward by hand, so timers, canvas
//     animations and "3 minutes ago" always reach the same point.
//   - Math.random gives the same numbers in the same order.
//   - CSS animations are finished or reset, and the text cursor is hidden.
const FRAME = 50, FRAMES = 40;

export async function capture(browser: Browser, config: Config, shot: Shot, { theme, size, device }: Variant): Promise<{ png: Buffer; steady: boolean }> {
  const context = await browser.newContext({
    viewport: size, deviceScaleFactor: config.scale, colorScheme: theme, hasTouch: device === "phone",
    reducedMotion: "reduce", locale: "en-US", timezoneId: "UTC", serviceWorkers: "block",
  });
  try {
    const page = await context.newPage();
    // The networkidle load event only fires once. Advancing the clock can
    // start more requests after that event, including delayed data fetches.
    const pending = new Set<Request>();
    let lastActivity = Date.now();
    const finished = (request: Request) => {
      if (pending.delete(request)) lastActivity = Date.now();
    };
    page.on("request", request => {
      if (["websocket", "eventsource"].includes(request.resourceType())) return;
      pending.add(request);
      lastActivity = Date.now();
    });
    page.on("requestfinished", finished);
    page.on("requestfailed", finished);
    const quiet = async () => {
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline && (pending.size || Date.now() - lastActivity < 500)) {
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    };
    const start = Date.parse(config.date);
    await page.clock.install({ time: start });
    await page.clock.pauseAt(start + 1000);
    const storage = Object.entries(config.localStorage).map(([key, value]) => [key, value.replaceAll("{theme}", theme)]);
    await page.addInitScript(({ storage, origin }) => {
      let seed = 1;
      Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      if (location.origin === origin) for (const [key, value] of storage) { try { localStorage.setItem(key, value); } catch { /* storage is blocked */ } }
    }, { storage, origin: new URL(config.url).origin });

    const response = await page.goto(new URL(shot.page, config.url).href, { waitUntil: "load", timeout: 45_000 });
    if (response && response.status() >= 400) throw new Error(`${shot.page} answered with ${response.status()}.`);
    if (shot.hide.length) await page.addStyleTag({ content: `${shot.hide.join(",")} { visibility: hidden !important; }` });

    // Blurred text can sometimes be read again, so the letters are removed, not smudged.
    if (shot.redact.length) {
      const it = `:is(${shot.redact.join(",")})`;
      await page.addStyleTag({ content: `${it}, ${it} *, ${it}::before, ${it}::after, ${it} *::before, ${it} *::after, ${it}::placeholder, ${it} *::placeholder { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }
        ${it} { background: #8d939c !important; border-radius: 5px !important; }
        ${it} *, ${it}::before, ${it}::after { visibility: hidden !important; }
        ${it}:is(img,svg,video,canvas) { visibility: hidden !important; }` });
    }

    // Twice: the first pass often starts new requests, such as data that loads after a delay.
    for (let pass = 0; pass < 2; pass++) {
      await quiet();
      for (let i = 0; i < FRAMES; i++) await page.clock.runFor(FRAME);
    }
    await quiet();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].filter(img => img.loading !== "lazy" || img.complete).map(img => img.decode().catch(() => {})));
    });

    const target = shot.selector ? page.locator(shot.selector).first() : page;
    if (shot.selector && !(await page.locator(shot.selector).count())) throw new Error(`Nothing on ${shot.page} matches "${shot.selector}".`);
    const take = () => target.screenshot({ animations: "disabled", caret: "hide", scale: "device", ...(shot.selector ? {} : { fullPage: shot.fullPage }) });
    // Keep the picture once two in a row are identical. Video and live data may never settle.
    let previous = await take();
    for (let i = 0; i < 6; i++) {
      await new Promise(resolve => setTimeout(resolve, 150));
      const next = await take();
      if (next.equals(previous)) return { png: next, steady: true };
      previous = next;
    }
    return { png: previous, steady: false };
  } finally {
    await context.close();
  }
}
