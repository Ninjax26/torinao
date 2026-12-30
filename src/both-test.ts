import { createServer } from "node:http";
import type { Frame, Page } from "playwright";
import { launch } from "./browser.js";
import { variants, type Shot } from "./config.js";
import { act } from "./demo-test.js";
import { explain, nameOf } from "./record.js";

// The rules of the frame in which GitHub shows a page on a pull request.
const RULES = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; worker-src 'none'; frame-src 'none'; child-src 'none'; media-src 'none'; object-src 'none'; manifest-src 'none'; base-uri 'none'; form-action 'none'; sandbox allow-scripts";
export type Tried = { steps: number; done: number; stopped?: string; missed: string[]; notes: string[] };

// Uses the new version the way it was recorded, under GitHub's rules, and sees whether the old one could follow.
export async function testBoth(html: string, shot: Shot, root: string): Promise<Tried> {
  const browser = await launch();
  const server = createServer((_, response) => { response.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": RULES }); response.end(html); });
  try {
    await new Promise<void>((done, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", done); });
    const { size, device, theme } = variants(shot)[0], context = await browser.newContext({ viewport: { width: Math.max(1280, size.width), height: Math.max(800, size.height + 90) }, hasTouch: device === "phone", colorScheme: theme, locale: "en-US" });
    const missed = new Set<string>(), notes = new Set<string>(), errors = new Set<string>(), page = await context.newPage();
    page.on("console", message => { const [, side, what] = /^Torinao: (Before|After): (.+)$/.exec(message.text()) ?? []; if (side === "Before") missed.add(what); else if (/^Torinao demo: /.test(message.text())) notes.add(message.text().slice(14)); });
    context.on("weberror", error => { errors.add(error.error().message.split("\n")[0].slice(0, 200)); });
    await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/`);
    // Only what is seen can be pressed at its real size.
    const show = page.getByRole("button", { name: "After", exact: true }); if (await show.waitFor({ timeout: 15_000 }).then(() => true, () => false)) await show.click();
    const inside = async (label: string) => await (await page.waitForSelector(`iframe[title="${label}"]`, { state: "attached", timeout: 15_000 })).contentFrame() as Frame;
    const asPage = (frame: Frame) => new Proxy(frame, { get: (_, key) => { if (key === "keyboard") return page.keyboard; const value = (frame as any)[key]; return typeof value === "function" ? value.bind(frame) : value; } }) as unknown as Page;
    const frame = await inside("After"), app = asPage(frame), other = html.includes("Before and After of") ? asPage(await inside("Before")) : null;
    const why = () => errors.size ? ` The page reported: ${[...errors].slice(0, 3).join(" / ")}` : "", steps = shot.steps ?? [];
    for (const end = Date.now() + 10_000; !await frame.evaluate(() => Boolean(document.body?.innerText.trim()) || document.querySelector("canvas,img,svg,video,input") !== null).catch(() => false);) {
      if (Date.now() > end) return { steps: steps.length, done: 0, stopped: `its first page stays empty.${why()}`, missed: [], notes: [...notes] };
      await new Promise(done => setTimeout(done, 100));
    }
    for (const [index, step] of steps.entries()) {
      try { await act(step, () => app, root, shot.strict, text => notes.add(text)); }
      catch (error) { return { steps: steps.length, done: index, stopped: `step ${index + 1} (${nameOf(step)}): ${(await explain(app, error as Error, shot.redact.length > 0)).split("\nCall log")[0]}${why()}`, missed: [...missed], notes: [...notes] }; }
      // These are set by the browser and not by a person, so the page does not pass them on.
      if (other && (step.kind === "choose" || step.kind === "upload")) await act(step, () => other, root, false, () => {}).catch(() => missed.add(`there is no “${step.target}”`));
      await new Promise(done => setTimeout(done, 400));
    }
    // The old version may still be looking.
    await new Promise(done => setTimeout(done, 2300));
    return { steps: steps.length, done: steps.length, missed: [...missed], notes: [...notes] };
  } finally { await browser.close(); server.closeAllConnections(); server.close(); }
}
