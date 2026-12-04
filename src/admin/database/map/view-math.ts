import type { Box } from "./layout";

/**
 * The map's camera as plain numbers: screen = world * k + (x, y). Zooming
 * keeps the point under the cursor still; fitting centres a box with a
 * margin. Pure and tested.
 */

export interface View {
  x: number;
  y: number;
  k: number;
}

export const MIN_K = 0.08;
export const MAX_K = 2.5;

const clamp = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k));

/** Zooms by `factor` about the screen point (px, py). */
export function zoomAt(v: View, px: number, py: number, factor: number): View {
  const k = clamp(v.k * factor);
  const r = k / v.k;
  return { k, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
}

/** The view that shows `box` whole and centred in a screen of `w` by `h`, at most at `maxK`. */
export function fitBox(box: Box, w: number, h: number, margin = 48, maxK = 1): View {
  if (box.w <= 0 || box.h <= 0 || w <= 0 || h <= 0) return { x: 0, y: 0, k: 1 };
  const k = clamp(Math.min((w - margin * 2) / box.w, (h - margin * 2) / box.h, maxK));
  return { k, x: (w - box.w * k) / 2 - box.x * k, y: (h - box.h * k) / 2 - box.y * k };
}

/** The part of the world a screen of `w` by `h` shows. */
export function visibleBox(v: View, w: number, h: number): Box {
  return { x: -v.x / v.k, y: -v.y / v.k, w: w / v.k, h: h / v.k };
}

/** The smallest box around all of these. */
export function unionBox(boxes: Box[]): Box {
  if (boxes.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
