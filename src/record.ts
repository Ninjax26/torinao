import { resolve } from "node:path";
import type { Locator, Page } from "playwright";
import type { Shot, Step, Variant } from "./config.js";
import { onThePage } from "./near.js";
import type { Stage } from "./stage.js";

export type Point = { x: number; y: number };
// What happens in the film, in order. "scene" is the index of a picture of the page.
export type Move =
  | { kind: "hold"; scene: number; ms: number }
  | { kind: "travel"; scene: number; to: Point }
  | { kind: "press"; scene: number }
  | { kind: "look"; scene: number; at: Point | null };

const SELECTOR = /^([.#[]|css=)/;
const FIELDS = "input:not([type=button],[type=submit],[type=hidden]),textarea,select,[contenteditable],[role=textbox],[role=combobox],[role=searchbox]";
export const isSelector = (target: string) => SELECTOR.test(target);
export const nameOf = (step: Step) => `${step.kind}: ${step.kind === "wait" ? step.for : step.kind === "press" ? step.key : step.target}`;

export class NotFound extends Error { constructor(readonly target: string, readonly field: boolean) { super(`could not find "${target}" on the page.`); } }
// Adds what the page has instead, so that a renamed button is quick to put right. With redact, names that are covered in
// the film could end up in a message on GitHub, so then nothing is added.
export async function explain(page: Page, error: Error, covered = false): Promise<string> {
  if (!(error instanceof NotFound) || covered || SELECTOR.test(error.target)) return error.message;
  const outline = await page.locator("body").ariaSnapshot({ timeout: 3000 }).catch(() => "");
  return error.message + onThePage(error.target, outline, error.field);
}

const ROLES = ["button", "link", "tab", "menuitem", "checkbox", "radio", "switch"] as const;
const visible = async (locator: Locator) => { const seen: Locator[] = []; for (const item of await locator.all()) if (await item.isVisible()) seen.push(item); return seen; };

// Finds what the step names: a CSS selector if it starts like one, otherwise words on the page. fits is how many things
// that could be, because the first of them may not be the one that was meant.
export async function pick(page: Page, target: string, field = false): Promise<{ item: Locator; fits: number }> {
  const whole = [true, false].map(exact => field
    ? [page.getByLabel(target, { exact }), page.getByPlaceholder(target, { exact }), page.getByRole("textbox", { name: target, exact }), page.getByRole("combobox", { name: target, exact })].map(item => item.and(page.locator(FIELDS)))
    : ROLES.map(role => page.getByRole(role, { name: target, exact })));
  // Things with exactly this name come before all that only contain it, whatever kind of thing they are.
  const tiers = SELECTOR.test(target) ? [[page.locator(target)]] : field ? whole : [...whole, [page.getByLabel(target)], [page.getByText(target)],
    // Two pieces side by side look like "Compare 1/3", but the page may hold them as "Compare1/3".
    [page.getByText(new RegExp(target.trim().split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*"), "i"))]];
  for (const tier of tiers) for (const locator of tier) {
    const [item] = await visible(locator);
    if (!item) continue;
    // One thing can match in more than one way, or as a button inside a link, and is counted once.
    const all = await Promise.all((await visible(tier.reduce((all, next) => all.or(next)))).map(match => match.elementHandle({ timeout: 1000 }).catch(() => null)));
    return { item, fits: await page.evaluate(all => all.filter(one => one && !all.some(other => other && other !== one && other.contains(one))).length, all) };
  }
  if (!SELECTOR.test(target) && await page.getByText(target, { exact: true }).count()) throw new Error(`"${target}" is there, but hidden. If it is inside a menu, add a step before this one that opens the menu.`);
  throw new NotFound(target, field);
}
export const find = async (page: Page, target: string, field = false): Promise<Locator> => (await pick(page, target, field)).item;

export class Unsure extends Error {}
const SURE = 'give the right one a data-testid, and use that in shots.yml, such as css=[data-testid="export"].';
// The same, for a step that does something. With strict, a name that fits more than one thing is a mistake. Otherwise it is worth a note.
export async function meant(page: Page, target: string, field: boolean, strict: boolean, note: (text: string) => void): Promise<Locator> {
  const { item, fits } = await pick(page, target, field);
  if (fits > 1 && strict) throw new Unsure(`"${target}" fits ${fits} things on the page. To be sure, ${SURE}`);
  if (fits > 1) note(`fits ${fits} things on the page, and the first was used. If that is the wrong one, ${SURE}`);
  return item;
}

export async function record(stage: Stage, shot: Shot, { size }: Variant): Promise<{ scenes: Buffer[]; moves: Move[]; steady: boolean; unsure: string[] }> {
  const { page } = stage;
  const scenes: Buffer[] = [], moves: Move[] = [];
  const unsure = new Set<string>();
  let steady = true, clock = 10_000;

  const scene = async () => {
    const picture = await stage.take();
    steady &&= picture.steady;
    if (!scenes.at(-1)?.equals(picture.png)) scenes.push(picture.png);
    return scenes.length - 1;
  };
  // Every step starts at the same moment on the page's clock, however long the one before took.
  const nextMoment = async () => { clock += 30_000; await stage.jumpTo(clock); };

  // Scrolls the way a person would, in a few eased stops, when the target is out of view.
  const reach = async (item: Locator, centre = false) => {
    const box = await item.boundingBox();
    if (!box) throw new Error("it has no size on the page.");
    const margin = Math.min(80, size.height / 6);
    if (centre || box.y < margin || box.y + box.height > size.height - margin) {
      const { from, to } = await page.evaluate(({ y, height }) => {
        const top = window.scrollY, most = document.documentElement.scrollHeight - window.innerHeight;
        return { from: top, to: Math.max(0, Math.min(most, top + y - Math.max(0, (window.innerHeight - height) / 2))) };
      }, { y: box.y, height: Math.min(box.height, size.height) });
      const stops = Math.abs(to - from) < 4 ? 0 : 9;
      for (let i = 1; i <= stops; i++) {
        const t = i / stops, eased = t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
        await page.evaluate(y => window.scrollTo({ top: y, behavior: "instant" }), Math.round(from + (to - from) * eased));
        if (i === stops) await stage.settle(400); else await stage.step(50);
        moves.push({ kind: "hold", scene: await scene(), ms: 60 });
      }
      await item.scrollIntoViewIfNeeded();
    }
    const at = await item.boundingBox();
    if (!at) throw new Error("it has no size on the page.");
    return { x: Math.round(at.x + at.width / 2), y: Math.round(at.y + at.height / 2) };
  };
  const goTo = async (item: Locator) => {
    const at = await reach(item), before = await scene();
    if (shot.zoom) moves.push({ kind: "look", scene: before, at });
    moves.push({ kind: "travel", scene: before, to: at });
    await page.mouse.move(at.x, at.y);
    await stage.settle(200);
    moves.push({ kind: "hold", scene: await scene(), ms: 250 });
  };
  const after = async (ms: number) => {
    await stage.settle(600, 2);
    const now = await scene();
    if (shot.zoom) moves.push({ kind: "look", scene: now, at: null });
    moves.push({ kind: "hold", scene: now, ms });
  };

  moves.push({ kind: "hold", scene: await scene(), ms: 900 });
  for (const [index, step] of shot.steps!.entries()) {
    const here = (target: string, field = false) => meant(page, target, field, shot.strict, text => unsure.add(`step ${index + 1} (${nameOf(step)}) ${text}`));
    try {
      await nextMoment();
      if (step.kind === "click") {
        const item = await here(step.target);
        await goTo(item);
        moves.push({ kind: "press", scene: scenes.length - 1 });
        await item.click({ timeout: 10_000 });
        await after(900);
      } else if (step.kind === "hover") {
        await goTo(await here(step.target));
        await after(900);
      } else if (step.kind === "type") {
        const item = await here(step.target, true);
        await goTo(item);
        moves.push({ kind: "press", scene: scenes.length - 1 });
        // The browser shows its own picker for these, so the value is set at once.
        const picked = await item.evaluate(el => el instanceof HTMLInputElement && /^(color|range|date|time|month|week|datetime-local)$/.test(el.type) ? el.type : null);
        if (picked) {
          const looks: Record<string, string> = { color: "#1f8a4c", date: "2025-01-31", time: "14:30", month: "2025-01", week: "2025-W05", "datetime-local": "2025-01-31T14:30", range: "a number between its lowest and highest" };
          const wanted = picked === "color" ? step.text.toLowerCase() : step.text;
          // The browser turns a colour it does not know into black, and moves a number that is too high, without a word.
          await item.fill(wanted, { timeout: 5000 }).then(async () => { if (await item.inputValue() !== wanted && picked !== "time" && picked !== "datetime-local") throw new Error(); }).catch(() => { throw new Error(`"${step.text}" does not fit a ${picked} field. It takes ${picked === "range" ? "" : "text such as "}${looks[picked]}.`); });
          await after(900); continue;
        }
        await item.click({ timeout: 10_000 });
        // What is already in the field is replaced.
        if (!step.text.length) {
          await item.fill("", { timeout: 10_000 });
          await after(500); continue;
        }
        if (await item.evaluate(el => ((el as HTMLInputElement).value ?? el.textContent ?? "") !== "")) await page.keyboard.press("ControlOrMeta+a");
        // Long texts are typed a few letters at a time, so the film stays short.
        const letters = [...step.text], chunk = Math.max(1, Math.ceil(letters.length / 24));
        for (let i = 0; i < letters.length; i += chunk) {
          await page.keyboard.type(letters.slice(i, i + chunk).join(""));
          await stage.step(50);
          moves.push({ kind: "hold", scene: await scene(), ms: 70 });
        }
        await after(500);
      } else if (step.kind === "choose") {
        const item = await here(step.target, true);
        await goTo(item);
        moves.push({ kind: "press", scene: scenes.length - 1 });
        await item.selectOption({ label: step.option }, { timeout: 5000 }).catch(() => { throw new Error(`there is no option "${step.option}".`); });
        await after(900);
      } else if (step.kind === "upload") {
        // The real file field is often hidden behind a button, so it does not have to be visible.
        const { page } = stage, field = SELECTOR.test(step.target) ? page.locator(step.target).first() : page.getByLabel(step.target).and(page.locator("input[type=file]")).or(page.locator("input[type=file]")).first();
        await field.setInputFiles(resolve(stage.root, step.file), { timeout: 5000 }).catch((error: Error) => { throw new Error(/ENOENT/.test(error.message) ? `could not find the file ${step.file}.` : "could not find the file field."); });
        await after(1200);
      } else if (step.kind === "press") {
        await page.keyboard.press(step.key);
        await after(900);
      } else if (step.kind === "scroll") {
        await reach(await here(step.target), true);
        await after(900);
      } else if (typeof step.for === "number") {
        await stage.settle(Math.min(step.for, 10_000));
        moves.push({ kind: "hold", scene: await scene(), ms: step.for });
      } else {
        const end = Date.now() + 20_000;
        for (;;) {
          if (await find(page, step.for).then(() => true, () => false)) break;
          if (Date.now() > end) throw new Error(`waited 20 seconds, but "${step.for}" did not appear.`);
          await page.clock.runFor(100);
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        // The waiting itself is cut from the film.
        await nextMoment();
        await after(900);
      }
    } catch (error) { throw new Error(`step ${index + 1} (${nameOf(step)}): ${await explain(page, error as Error, shot.redact.length > 0)}${[...unsure].slice(0, 3).map(item => ` Perhaps this is why: ${item}`).join("")}`); }
  }
  moves.push({ kind: "hold", scene: scenes.length - 1, ms: 1600 });
  return { scenes, moves, steady, unsure: [...unsure] };
}
