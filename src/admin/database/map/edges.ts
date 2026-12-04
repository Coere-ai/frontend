import { HEAD_H, ROW_H, type Box } from "./layout";

/**
 * The map's foreign key lines, from the column that points to the column
 * it points at. Each is orthogonal with rounded corners: out of the side
 * of the source card that faces the target, along to a channel in the gap
 * beside the target, up or down, then into the target's row. Lines into
 * the same side of the same card get their own lane in that gap, the
 * farthest outermost, so a busy key (profiles.id) reads as a neat bundle
 * instead of one smudge. Two cards stacked in one column join with a loop
 * out to the right. Pure and tested.
 */

export interface EdgeInput {
  id: string;
  from: string;
  fromColumn: string;
  to: string;
  toColumn: string;
}

export interface Edge extends EdgeInput {
  d: string;
  sx: number;
  sy: number;
  ex: number;
  ey: number;
}

/** How far from the target's side the first lane runs, and the most lanes squeeze into. */
const LANE_START = 18;
const LANE_STEP = 7;
const MAX_SPREAD = 64;
const LOOP_OUT = 28;
const RADIUS = 9;

/** The middle of a column's row on its card. */
export function rowY(box: Box, index: number): number {
  return box.y + HEAD_H + index * ROW_H + ROW_H / 2;
}

/** Three straight runs (along, up or down, along) with rounded corners. */
export function orthPath(sx: number, sy: number, cx: number, ex: number, ey: number): string {
  const f = (n: number) => Math.round(n * 10) / 10;
  const dy = ey - sy;
  if (Math.abs(dy) < 0.5) return `M${f(sx)} ${f(sy)}H${f(ex)}`;
  const d1 = Math.sign(cx - sx) || 1;
  const d2 = Math.sign(ex - cx) || 1;
  const dv = Math.sign(dy);
  const r = Math.max(0, Math.min(RADIUS, Math.abs(dy) / 2, Math.abs(cx - sx), Math.abs(ex - cx)));
  return [
    `M${f(sx)} ${f(sy)}`,
    `H${f(cx - d1 * r)}`,
    `Q${f(cx)} ${f(sy)} ${f(cx)} ${f(sy + dv * r)}`,
    `V${f(ey - dv * r)}`,
    `Q${f(cx)} ${f(ey)} ${f(cx + d2 * r)} ${f(ey)}`,
    `H${f(ex)}`,
  ].join("");
}

type Side = "left" | "right";

interface Planned extends EdgeInput {
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  side: Side;
  loop: boolean;
  /** The x a lane may not cross: the source's facing side, so a lane never runs back over it. */
  limit: number;
}

/** Every line's ends and the side of the target it enters. Lines whose cards or columns are missing are left out. */
function plan(edges: EdgeInput[], cards: Record<string, Box>, columnIndex: (table: string, column: string) => number): Planned[] {
  const out: Planned[] = [];
  for (const e of edges) {
    const a = cards[e.from];
    const b = cards[e.to];
    const ia = columnIndex(e.from, e.fromColumn);
    const ib = columnIndex(e.to, e.toColumn);
    if (!a || !b || ia < 0 || ib < 0) continue;
    const sy = rowY(a, ia);
    const ey = rowY(b, ib);
    if (a.x + a.w <= b.x) out.push({ ...e, sx: a.x + a.w, sy, ex: b.x, ey, side: "left", loop: false, limit: a.x + a.w });
    else if (b.x + b.w <= a.x) out.push({ ...e, sx: a.x, sy, ex: b.x + b.w, ey, side: "right", loop: false, limit: a.x });
    else out.push({ ...e, sx: a.x + a.w, sy, ex: b.x + b.w, ey, side: "right", loop: true, limit: Math.max(a.x + a.w, b.x + b.w) });
  }
  return out;
}

export function routeEdges(edges: EdgeInput[], cards: Record<string, Box>, columnIndex: (table: string, column: string) => number): Edge[] {
  const planned = plan(edges, cards, columnIndex);
  const groups = new Map<string, Planned[]>();
  for (const p of planned) {
    const key = `${p.to}|${p.side}|${p.loop}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const out: Edge[] = [];
  for (const group of groups.values()) {
    // The farthest line takes the outermost lane, so lanes nest and do not cross near the target.
    group.sort((a, b) => Math.abs(a.ey - a.sy) + Math.abs(a.ex - a.sx) / 4 - (Math.abs(b.ey - b.sy) + Math.abs(b.ex - b.sx) / 4) || a.id.localeCompare(b.id));
    const step = group.length > 1 ? Math.min(LANE_STEP, MAX_SPREAD / (group.length - 1)) : 0;
    group.forEach((p, i) => {
      let cx: number;
      if (p.loop) cx = p.limit + LOOP_OUT + i * step;
      else {
        // The lane sits in the gap beside the target; when the cards are too close for it, the line turns halfway.
        const dir = p.side === "left" ? -1 : 1;
        const lane = p.ex + dir * (LANE_START + i * step);
        const room = (lane - p.limit) * -dir;
        cx = room >= 8 ? lane : (p.limit + p.ex) / 2;
      }
      out.push({ id: p.id, from: p.from, fromColumn: p.fromColumn, to: p.to, toColumn: p.toColumn, sx: p.sx, sy: p.sy, ex: p.ex, ey: p.ey, d: orthPath(p.sx, p.sy, cx, p.ex, p.ey) });
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
