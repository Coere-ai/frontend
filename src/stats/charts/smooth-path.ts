/**
 * A line through points as a smooth SVG path that never overshoots: a
 * monotone cubic (Fritsch and Carlson, as d3's curveMonotoneX draws it).
 * Between two points the curve stays inside their two values, so a day of
 * zero spend never dips below the axis and a peak is never drawn higher
 * than it was. Pure, so the tests pin both promises.
 */

export interface XY {
  x: number;
  y: number;
}

const f = (n: number) => n.toFixed(1);

/** The slope at each point: zero at a turn, else a weighted mean that keeps each segment monotone. */
function tangents(p: readonly XY[]): number[] {
  const n = p.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = p[i + 1]!.x - p[i]!.x;
    d.push(dx === 0 ? 0 : (p[i + 1]!.y - p[i]!.y) / dx);
  }
  const m: number[] = new Array(n).fill(0);
  m[0] = d[0] ?? 0;
  m[n - 1] = d[n - 2] ?? 0;
  for (let i = 1; i < n - 1; i++) {
    const a = d[i - 1]!;
    const b = d[i]!;
    if (a === 0 || b === 0 || Math.sign(a) !== Math.sign(b)) {
      m[i] = 0;
      continue;
    }
    const h0 = p[i]!.x - p[i - 1]!.x;
    const h1 = p[i + 1]!.x - p[i]!.x;
    // The weighted harmonic mean of the two slopes.
    const w1 = 2 * h1 + h0;
    const w2 = h1 + 2 * h0;
    m[i] = (w1 + w2) / (w1 / a + w2 / b);
  }
  return m;
}

/** "M x,y C ..." through every point. One point is a move only; two are a straight line. */
export function smoothPath(points: readonly XY[]): string {
  const n = points.length;
  if (n === 0) return "";
  const first = points[0]!;
  if (n === 1) return `M${f(first.x)},${f(first.y)}`;
  if (n === 2) return `M${f(first.x)},${f(first.y)} L${f(points[1]!.x)},${f(points[1]!.y)}`;
  const m = tangents(points);
  let d = `M${f(first.x)},${f(first.y)}`;
  for (let i = 0; i < n - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const h = (b.x - a.x) / 3;
    d += ` C${f(a.x + h)},${f(a.y + m[i]! * h)} ${f(b.x - h)},${f(b.y - m[i + 1]! * h)} ${f(b.x)},${f(b.y)}`;
  }
  return d;
}
