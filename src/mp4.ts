import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { launch } from "./browser.js";
import { ConfigError, variants, type Config } from "./config.js";
import { darkroom } from "./film.js";
import { didYouMean } from "./near.js";

// Sites such as X take no GIF or WebP of this size, so a finished film can be turned into an MP4.
export async function makeMp4(config: Config, root: string, name: string, say: (text: string) => void, ready = async () => {}): Promise<void> {
  const shot = config.shots.find(shot => shot.name === name);
  if (!shot) throw new ConfigError(`shots.yml has no shot called "${name}".${didYouMean(name, config.shots.map(({ name }) => name))}`);
  if (!shot.steps) throw new ConfigError(`"${name}" is a picture and not a film.`);
  const encoder = await readFile(join(dirname(createRequire(import.meta.url).resolve("h264-mp4-encoder/package.json")), "embuild/dist/h264-mp4-encoder.web.js"));
  const films = await Promise.all(variants(shot).map(async ({ file }) => ({ file, data: await readFile(resolve(root, config.out, file)).catch(() => { throw new ConfigError(`There is no ${join(config.out, file)} yet. Make the film first: torinao`); }) })));
  await ready();
  const browser = await launch();
  try {
    for (const { file, data } of films) {
      const { bytes, seconds, width, height } = await darkroom(browser, { film: data, "encoder.js": encoder }, page => page.evaluate(encode, `image/${shot.format}`));
      const video = Buffer.from(bytes, "base64"), out = file.replace(/\.\w+$/, ".mp4");
      await writeFile(resolve(root, out), video);
      say(`Saved ${out}: ${seconds.toFixed(1)} seconds, ${width}x${height}, ${(video.length / 1048576).toFixed(1)} MB. It is for posting. Leave it out of git.`);
    }
  } finally { await browser.close(); }
}

// Runs inside the browser.
async function encode(type: string) {
  const RATE = 30;
  await new Promise((done, fail) => { const script = document.createElement("script"); script.src = "/encoder.js"; script.onload = done; script.onerror = fail; document.head.append(script); });
  const { createH264MP4Encoder } = (window as unknown as { HME: { createH264MP4Encoder: () => Promise<any> } }).HME;
  const decoder = new ImageDecoder({ type, data: await (await fetch("/film")).arrayBuffer() });
  await decoder.tracks.ready; await decoder.completed;
  const count = decoder.tracks.selectedTrack!.frameCount;
  let encoder: any, canvas!: OffscreenCanvas, time = 0, made = 0, width = 0, height = 0;
  for (let i = 0; i < count; i++) {
    const { image } = await decoder.decode({ frameIndex: i });
    if (!encoder) {
      // H.264 stores colour for two pixels at a time.
      width = image.displayWidth & ~1; height = image.displayHeight & ~1;
      canvas = new OffscreenCanvas(width, height); encoder = await createH264MP4Encoder();
      Object.assign(encoder, { width, height, frameRate: RATE, quantizationParameter: 20, speed: 2, groupOfPictures: RATE * 2 }); encoder.initialize();
    }
    const c = canvas.getContext("2d", { willReadFrequently: true })!; c.drawImage(image, 0, 0);
    time += (image.duration ?? 0) / 1e6; image.close();
    const { data } = c.getImageData(0, 0, width, height);
    for (; made < Math.max(1, Math.round(time * RATE)); made++) encoder.addFrameRgba(data);
  }
  encoder.finalize();
  const bytes = encoder.FS.readFile(encoder.outputFilename) as Uint8Array; encoder.delete();
  let text = ""; for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { bytes: btoa(text), seconds: made / RATE, width, height };
}
