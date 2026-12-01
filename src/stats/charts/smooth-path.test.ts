import assert from "node:assert/strict";
import { test } from "node:test";

import { smoothPath, type XY } from "./smooth-path";

/** The y values the path's cubic segments pass through, sampled finely. */
function sampleY(path: string): number[] {
  const nums = (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  const out: number[] = [];
  let y0 = nums[1]!;
  for (let i = 2; i + 6 <= nums.length; i += 6) {
    const [, c1y, , c2y, , y1] = nums.slice(i, i + 6) as [number, number, number, number, number, number];
    for (let t = 0; t <= 1; t += 0.02) {
      const u = 1 - t;
      out.push(u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y1);
    }
    y0 = y1;
  }
  return out;
}

test("an empty, single or two point line is plain", () => {
  assert.equal(smoothPath([]), "");
  assert.equal(smoothPath([{ x: 1, y: 2 }]), "M1.0,2.0");
  assert.equal(smoothPath([{ x: 0, y: 0 }, { x: 10, y: 5 }]), "M0.0,0.0 L10.0,5.0");
});

test("the curve passes through every point", () => {
  const pts: XY[] = [{ x: 0, y: 100 }, { x: 10, y: 40 }, { x: 20, y: 70 }, { x: 30, y: 10 }];
  const d = smoothPath(pts);
  assert.ok(d.startsWith("M0.0,100.0"));
  for (const p of pts.slice(1)) assert.ok(d.includes(` ${p.x.toFixed(1)},${p.y.toFixed(1)}`), `${p.x},${p.y} missing from ${d}`);
});

test("it never overshoots: a zero day stays on the axis and a peak is never drawn higher", () => {
  // y grows downward in SVG: 200 is the axis (zero), 20 is the peak.
  const pts: XY[] = [{ x: 0, y: 200 }, { x: 10, y: 200 }, { x: 20, y: 20 }, { x: 30, y: 200 }, { x: 40, y: 200 }, { x: 50, y: 120 }];
  const ys = sampleY(smoothPath(pts));
  assert.ok(Math.max(...ys) <= 200.05, `dips below the axis to ${Math.max(...ys)}`);
  assert.ok(Math.min(...ys) >= 19.95, `rises past the peak to ${Math.min(...ys)}`);
});
