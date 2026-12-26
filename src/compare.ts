import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

export type Change = { changed: boolean; share: number; reason: "same" | "new" | "size" | "pixels" };

// tolerance is the share of the picture that may differ, for example 0.0002 is 0.02%.
export function compare(before: Buffer | null, after: Buffer, tolerance: number): Change {
  if (!before) return { changed: true, share: 1, reason: "new" };
  if (before.equals(after)) return { changed: false, share: 0, reason: "same" };
  let a: PNG;
  const b = PNG.sync.read(after);
  try { a = PNG.sync.read(before); } catch { return { changed: true, share: 1, reason: "new" }; }
  if (a.width !== b.width || a.height !== b.height) return { changed: true, share: 1, reason: "size" };
  const share = pixelmatch(a.data, b.data, undefined, a.width, a.height, { threshold: 0.1 }) / (a.width * a.height);
  return share > tolerance ? { changed: true, share, reason: "pixels" } : { changed: false, share, reason: "same" };
}
