import type { Size } from "./config.js";
import type { Move, Point } from "./record.js";

// One frame of the film. Points and the camera are in page pixels.
export type Frame = { scene: number; cursor: Point | null; press: number; camera: { x: number; y: number; zoom: number }; ms: number };
const STEP = 50, ZOOM = 1.6;
const ease = (t: number) => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function toFrames(moves: Move[], size: Size, touch: boolean): Frame[] {
  const frames: Frame[] = [];
  const middle = { x: size.width / 2, y: size.height / 2, zoom: 1 };
  let cursor: Point = { x: size.width * .62, y: size.height * .7 }, shown = false, camera = middle;
  const add = (scene: number, ms: number, press = 0) => {
    const frame: Frame = { scene, cursor: shown ? { ...cursor } : null, press, camera: { ...camera }, ms }, last = frames.at(-1);
    if (last && JSON.stringify({ ...last, ms: 0 }) === JSON.stringify({ ...frame, ms: 0 })) last.ms += ms; else frames.push(frame);
  };
  for (const move of moves) {
    if (move.kind === "hold") add(move.scene, move.ms);
    else if (move.kind === "travel") {
      const from = cursor, far = Math.hypot(move.to.x - from.x, move.to.y - from.y);
      // A finger does not slide across the screen between taps.
      if (touch) { cursor = move.to; continue; }
      shown = true;
      const count = Math.max(1, Math.min(16, Math.round(5 + far / 80)));
      for (let i = 1; far > 1 && i <= count; i++) {
        const t = ease(i / count);
        // A slight curve, because hands do not move in straight lines.
        const bend = Math.sin(t * Math.PI) * Math.min(36, far * .06);
        cursor = i === count ? move.to : { x: Math.round(mix(from.x, move.to.x, t) - (move.to.y - from.y) / far * bend), y: Math.round(mix(from.y, move.to.y, t) + (move.to.x - from.x) / far * bend) };
        add(move.scene, STEP);
      }
    } else if (move.kind === "press") {
      shown = true;
      for (let i = 1; i <= 7; i++) add(move.scene, STEP, i / 7);
      if (touch) shown = false;
    } else {
      const from = camera, half = { x: size.width / 2 / ZOOM, y: size.height / 2 / ZOOM };
      // The camera never shows anything outside the page.
      const to = move.at ? { x: Math.max(half.x, Math.min(size.width - half.x, move.at.x)), y: Math.max(half.y, Math.min(size.height - half.y, move.at.y)), zoom: ZOOM } : middle;
      if (from.x === to.x && from.y === to.y && from.zoom === to.zoom) continue;
      for (let i = 1; i <= 10; i++) { const t = ease(i / 10); camera = i === 10 ? to : { x: mix(from.x, to.x, t), y: mix(from.y, to.y, t), zoom: mix(from.zoom, to.zoom, t) }; add(move.scene, STEP); }
    }
  }
  return frames;
}
