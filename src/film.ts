import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Browser, Page } from "playwright";
import type { Shot, Variant } from "./config.js";
import { toFrames, type Frame } from "./frames.js";
import type { Move } from "./record.js";

const HOME = "https://torinao.invalid/";
const encoder = () => readFile(join(dirname(createRequire(import.meta.url).resolve("gifenc")), "gifenc.esm.js"));

// Opens an empty page that can only read the files given here. Nothing goes over the network.
export async function darkroom<T>(browser: Browser, files: Record<string, Buffer>, work: (page: Page) => Promise<T>): Promise<T> {
  const context = await browser.newContext({ deviceScaleFactor: 1 });
  try {
    await context.route("**", route => {
      const url = route.request().url();
      if (url === HOME) return route.fulfill({ contentType: "text/html", body: "<!doctype html>" });
      const name = url.slice(HOME.length), body = url.startsWith(HOME) ? files[name] : undefined;
      return body ? route.fulfill({ contentType: name.endsWith(".js") ? "text/javascript" : "application/octet-stream", body }) : route.abort();
    });
    const page = await context.newPage();
    await page.goto(HOME);
    return await work(page);
  } finally { await context.close(); }
}

export async function film(browser: Browser, shot: Shot, { size, device }: Variant, scenes: Buffer[], moves: Move[]): Promise<Buffer> {
  const touch = device === "phone", frames = toFrames(moves, size, touch);
  const width = Math.min(shot.width ?? 960, shot.width ?? size.width), height = Math.round(size.height * width / size.width);
  const files: Record<string, Buffer> = { "gifenc.js": await encoder() };
  scenes.forEach((png, i) => { files[`${i}.png`] = png; });
  const base64 = await darkroom(browser, files, page => page.evaluate(draw, { frames, width, height, size, touch, format: shot.format, scenes: scenes.length }));
  return Buffer.from(base64, "base64");
}

type Job = { frames: Frame[]; width: number; height: number; size: { width: number; height: number }; touch: boolean; format: "gif" | "webp"; scenes: number };

// Runs inside the browser: draws every frame, keeps only the pixels that changed, and encodes the film.
async function draw({ frames, width, height, size, touch, format, scenes }: Job): Promise<string> {
  const pictures = await Promise.all(Array.from({ length: scenes }, async (_, i) => createImageBitmap(await (await fetch(`/${i}.png`)).blob())));
  const canvas = new OffscreenCanvas(width, height), c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.imageSmoothingQuality = "high";
  const pixel = width / size.width;

  const paint = ({ scene, cursor, press, camera }: Frame) => {
    const picture = pictures[scene], ratio = picture.width / size.width;
    const w = size.width / camera.zoom, h = size.height / camera.zoom, left = camera.x - w / 2, top = camera.y - h / 2;
    c.drawImage(picture, left * ratio, top * ratio, w * ratio, h * ratio, 0, 0, width, height);
    if (!cursor) return;
    c.save();
    c.translate((cursor.x - left) * pixel * camera.zoom, (cursor.y - top) * pixel * camera.zoom);
    const scale = Math.max(.75, pixel) * (1 + (camera.zoom - 1) * .5);
    c.scale(scale, scale);
    if (press) {
      c.beginPath(); c.arc(0, 0, 6 + press * 20, 0, Math.PI * 2);
      c.fillStyle = `rgb(60 120 255 / ${.28 * (1 - press)})`; c.fill();
      c.lineWidth = 2.5; c.strokeStyle = `rgb(60 120 255 / ${.9 * (1 - press)})`; c.stroke();
    }
    if (touch) { c.beginPath(); c.arc(0, 0, 13, 0, Math.PI * 2); c.fillStyle = "rgb(30 30 40 / .42)"; c.fill(); c.lineWidth = 2; c.strokeStyle = "rgb(255 255 255 / .9)"; c.stroke(); }
    else {
      // The arrow dips a little while the button is down.
      const dip = press && press < .5 ? .86 : 1; c.scale(dip * 1.25, dip * 1.25);
      c.shadowColor = "rgb(0 0 0 / .35)"; c.shadowBlur = 4; c.shadowOffsetY = 1.5;
      c.beginPath(); for (const [x, y] of [[0, 0], [0, 17], [4, 13.2], [6.6, 19.2], [9.4, 18], [6.8, 12.2], [12.2, 12.2]]) c.lineTo(x, y); c.closePath();
      c.fillStyle = "#111"; c.fill(); c.shadowColor = "transparent"; c.lineWidth = 1.4; c.lineJoin = "round"; c.strokeStyle = "#fff"; c.stroke();
    }
    c.restore();
  };

  // Frames that look the same become one longer frame.
  type Cel = { pixels: Uint8ClampedArray; box: [number, number, number, number]; ms: number };
  const parts: Uint8Array[] = [];
  const gif = format === "gif" ? (await import(`${location.origin}/gifenc.js`)) as { GIFEncoder: () => any; quantize: (...a: any[]) => number[][] } : null;
  const out = gif?.GIFEncoder();
  let before: Uint32Array | null = null, waiting: Cel | null = null;

  // A GIF has 256 colours. The whole film shares one set, so a colour never shifts between frames
  // and leaves a ghost behind. The most used exact colours, such as backgrounds, are kept as they are.
  const CLEAR = 255, nearest = new Map<number, number>();
  let palette: number[][] = [];
  if (gif) {
    const count = new Map<number, number>(), some: number[] = [], every = Math.max(1, Math.floor(frames.length / 24));
    for (let f = 0; f < frames.length; f += every) {
      paint(frames[f]);
      const colours = new Uint32Array(c.getImageData(0, 0, width, height).data.buffer);
      for (let i = f % 7; i < colours.length; i += 7) { count.set(colours[i], (count.get(colours[i]) ?? 0) + 1); if (i % 5 === 0) some.push(colours[i]); }
    }
    const rgb = (value: number) => [value & 255, (value >> 8) & 255, (value >> 16) & 255];
    const exact = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 48).map(([value]) => rgb(value));
    palette = [...exact, ...gif.quantize(new Uint8ClampedArray(new Uint32Array(some).buffer), 255 - exact.length, { format: "rgb565" })].map(colour => colour.slice(0, 3));
    while (palette.length < 256) palette.push([0, 0, 0]);
  }
  const index = (value: number) => {
    let found = nearest.get(value);
    if (found === undefined) {
      const r = value & 255, g = (value >> 8) & 255, b = (value >> 16) & 255; let best = Infinity; found = 0;
      for (let i = 0; i < CLEAR; i++) { const p = palette[i], d = 2 * (p[0] - r) ** 2 + 4 * (p[1] - g) ** 2 + 3 * (p[2] - b) ** 2; if (d < best) { best = d; found = i; if (!d) break; } }
      nearest.set(value, found);
    }
    return found;
  };
  let shown: Uint8Array | null = null;

  const write = async ({ pixels, box: [x, y, w, h], ms }: Cel) => {
    if (gif) {
      const now = new Uint32Array(pixels.buffer), next = new Uint8Array(now.length), changed = new Uint8Array(now.length);
      for (let i = 0; i < now.length; i++) { next[i] = index(now[i]); changed[i] = shown && next[i] === shown[i] ? CLEAR : next[i]; }
      if (!shown) out.writeFrame(changed, width, height, { palette, delay: ms, repeat: 0 });
      else out.writeFrame(changed, width, height, { delay: ms, transparent: true, transparentIndex: CLEAR, dispose: 1 });
      shown = next;
      return;
    }
    const patch = new OffscreenCanvas(w, h), p = patch.getContext("2d")!;
    p.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
    const still = new Uint8Array(await (await patch.convertToBlob({ type: "image/webp", quality: .82 })).arrayBuffer()), view = new DataView(still.buffer);
    // An animated WebP is still WebPs in a row, each with its place and length in front.
    let image = new Uint8Array();
    for (let at = 12; at + 8 <= still.length;) {
      const name = String.fromCharCode(...still.subarray(at, at + 4)), length = view.getUint32(at + 4, true), end = at + 8 + length + (length & 1);
      if (["ALPH", "VP8 ", "VP8L"].includes(name)) { const joined = new Uint8Array(image.length + end - at); joined.set(image); joined.set(still.subarray(at, end), image.length); image = joined; }
      at = end;
    }
    const part = new Uint8Array(24 + image.length), v = new DataView(part.buffer);
    const three = (at: number, value: number) => { v.setUint16(at, value & 0xffff, true); part[at + 2] = value >> 16; };
    part.set([65, 78, 77, 70]); v.setUint32(4, 16 + image.length, true);
    three(8, x / 2); three(11, y / 2); three(14, w - 1); three(17, h - 1); three(20, ms); part[23] = 2;
    part.set(image, 24); parts.push(part);
  };

  for (const frame of frames) {
    paint(frame);
    const image = c.getImageData(0, 0, width, height), now = new Uint32Array(image.data.buffer.slice(0));
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    if (before) for (let i = 0, y = 0; y < height; y++) for (let x = 0; x < width; x++, i++) if (now[i] !== before[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    if (before && x1 < 0) { waiting!.ms += frame.ms; continue; }
    if (waiting) await write(waiting);
    if (gif || !before) {
      waiting = { pixels: image.data, box: [0, 0, width, height], ms: frame.ms };
    } else {
      x0 -= x0 & 1; y0 -= y0 & 1;
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      waiting = { pixels: c.getImageData(x0, y0, w, h).data, box: [x0, y0, w, h], ms: frame.ms };
    }
    before = now;
  }
  if (waiting) await write(waiting);

  let bytes: Uint8Array;
  if (out) { out.finish(); bytes = out.bytes(); }
  else {
    const body = parts.reduce((sum, part) => sum + part.length, 0);
    bytes = new Uint8Array(44 + body); const v = new DataView(bytes.buffer);
    const word = (at: number, text: string) => { for (let i = 0; i < 4; i++) bytes[at + i] = text.charCodeAt(i); };
    word(0, "RIFF"); v.setUint32(4, 36 + body, true); word(8, "WEBP");
    word(12, "VP8X"); v.setUint32(16, 10, true); bytes[20] = 2;
    v.setUint16(24, (width - 1) & 0xffff, true); bytes[26] = (width - 1) >> 16; v.setUint16(27, (height - 1) & 0xffff, true); bytes[29] = (height - 1) >> 16;
    word(30, "ANIM"); v.setUint32(34, 6, true); v.setUint32(38, 0xffffffff, true); v.setUint16(42, 0, true);
    let at = 44; for (const part of parts) { bytes.set(part, at); at += part.length; }
  }
  let text = ""; for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

// The largest share of any frame that differs, or null when the films cannot be lined up.
export async function compareFilms(browser: Browser, before: Buffer, after: Buffer, format: "gif" | "webp"): Promise<number | null> {
  return darkroom(browser, { before, after }, page => page.evaluate(async type => {
    const open = async (name: string) => {
      const decoder = new ImageDecoder({ type, data: await (await fetch(`/${name}`)).arrayBuffer() });
      await decoder.tracks.ready; await decoder.completed;
      return { decoder, count: decoder.tracks.selectedTrack!.frameCount };
    };
    try {
      const [a, b] = await Promise.all([open("before"), open("after")]);
      if (a.count !== b.count) return null;
      let canvas: OffscreenCanvas | null = null, worst = 0;
      const read = async (film: typeof a, i: number) => {
        const { image } = await film.decoder.decode({ frameIndex: i });
        const w = image.displayWidth, h = image.displayHeight, ms = image.duration;
        if (!canvas || canvas.width !== w || canvas.height !== h) canvas = new OffscreenCanvas(w, h);
        const c = canvas.getContext("2d", { willReadFrequently: true })!; c.drawImage(image, 0, 0); image.close();
        return { w, h, ms, data: c.getImageData(0, 0, w, h).data };
      };
      for (let i = 0; i < a.count; i++) {
        const x = await read(a, i), y = await read(b, i);
        if (x.w !== y.w || x.h !== y.h || x.ms !== y.ms) return null;
        let off = 0;
        for (let k = 0; k < x.data.length; k += 4) if (Math.abs(x.data[k] - y.data[k]) + Math.abs(x.data[k + 1] - y.data[k + 1]) + Math.abs(x.data[k + 2] - y.data[k + 2]) > 60) off++;
        worst = Math.max(worst, off / (x.w * x.h));
      }
      return worst;
    } catch { return null; }
  }, `image/${format}`));
}
