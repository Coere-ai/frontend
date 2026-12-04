import { AREAS, type AreaId } from "../areas";

/**
 * The map's automatic layout. Tables sit in their area's group, each group
 * a few columns of cards. The group with the most links (accounts, around
 * profiles) goes in the middle, and the others are added one at a time on
 * whichever side holds the group they link to most, so most lines stay
 * short and few cross. Inside a group, the tables that link toward the
 * middle fill the column nearest it, and a table follows the one it points
 * at. The column height is picked so the whole map is about as wide as a
 * screen is. Pure, deterministic and tested.
 */

export const CARD_W = 272;
export const HEAD_H = 40;
export const ROW_H = 26;
export const CARD_PAD = 6;
export const COL_GAP = 104;
export const ROW_GAP = 32;
export const AREA_GAP = 168;
/** What one table already on a side weighs against putting another group there, in links. */
const SIDE_COST = 0.12;
/** Room above a group for its label. */
export const AREA_HEAD = 40;

export const cardHeight = (columns: number): number => HEAD_H + columns * ROW_H + CARD_PAD;

export interface LayoutTable {
  name: string;
  area: AreaId;
  columns: number;
}

export interface LayoutLink {
  from: string;
  to: string;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  cards: Record<string, Box>;
  areas: { id: AreaId; label: string; box: Box }[];
  bounds: Box;
}

/** Links counted between every pair of areas, both ways. */
function areaWeights(tables: LayoutTable[], links: LayoutLink[]): Map<string, number> {
  const area = new Map(tables.map((t) => [t.name, t.area]));
  const w = new Map<string, number>();
  for (const l of links) {
    const a = area.get(l.from);
    const b = area.get(l.to);
    if (!a || !b || a === b) continue;
    for (const key of [`${a}|${b}`, `${b}|${a}`]) w.set(key, (w.get(key) ?? 0) + 1);
  }
  return w;
}

/** The groups left to right: the busiest in the middle, each next one beside the group it links to most. */
export function areaOrder(tables: LayoutTable[], links: LayoutLink[]): AreaId[] {
  const present = AREAS.map((a) => a.id).filter((id) => tables.some((t) => t.area === id));
  if (present.length === 0) return [];
  const w = areaWeights(tables, links);
  const weight = (a: string, b: string) => w.get(`${a}|${b}`) ?? 0;
  const total = (a: string) => present.reduce((s, b) => s + weight(a, b), 0);
  const rank = (a: AreaId) => present.indexOf(a);
  const hub = [...present].sort((a, b) => total(b) - total(a) || rank(a) - rank(b))[0]!;
  const order: AreaId[] = [hub];
  const left: AreaId[] = [];
  const right: AreaId[] = [];
  const rest = present.filter((a) => a !== hub);
  while (rest.length) {
    const placed = [...left, hub, ...right];
    rest.sort((a, b) => placed.reduce((s, p) => s + weight(b, p), 0) - placed.reduce((s, p) => s + weight(a, p), 0) || rank(a) - rank(b));
    const next = rest.shift()!;
    // The side whose groups it links to more, by nearness; a tie goes to the shorter side.
    const pull = (side: AreaId[]) => side.reduce((s, p, i) => s + weight(next, p) / (side.length - i), 0) + weight(next, hub);
    // Each table already on a side costs a little, so both sides fill and the busiest group stays near the middle.
    const size = (side: AreaId[]) => tables.filter((t) => side.includes(t.area)).length;
    const l = pull(left) - SIDE_COST * size(left);
    const r = pull([...right].reverse()) - SIDE_COST * size(right);
    if (l > r || (l === r && left.length < right.length)) left.unshift(next);
    else right.push(next);
  }
  order.splice(0, 1, ...left, hub, ...right);
  return order;
}

/**
 * The tables of one group in reading order. The table most pointed at
 * leads; then by links toward other groups; and each table pulls the
 * tables of its group that point at it in right after it.
 */
function orderInArea(tables: LayoutTable[], links: LayoutLink[]): LayoutTable[] {
  const names = new Set(tables.map((t) => t.name));
  const inbound = (n: string) => links.filter((l) => l.to === n && l.from !== n).length;
  const outward = (n: string) => links.filter((l) => (l.from === n && !names.has(l.to)) || (l.to === n && !names.has(l.from))).length;
  const sorted = [...tables].sort((a, b) => inbound(b.name) - inbound(a.name) || outward(b.name) - outward(a.name) || a.name.localeCompare(b.name));
  const out: LayoutTable[] = [];
  const seen = new Set<string>();
  const visit = (t: LayoutTable) => {
    if (seen.has(t.name)) return;
    seen.add(t.name);
    out.push(t);
    for (const s of sorted) if (!seen.has(s.name) && links.some((l) => l.from === s.name && l.to === t.name)) visit(s);
  };
  for (const t of sorted) visit(t);
  return out;
}

/** Splits cards into columns of about `target` height, in order. */
function fillColumns(tables: LayoutTable[], target: number): LayoutTable[][] {
  const cols: LayoutTable[][] = [[]];
  let h = 0;
  for (const t of tables) {
    const add = cardHeight(t.columns) + (h > 0 ? ROW_GAP : 0);
    if (h > 0 && h + add > target) {
      cols.push([]);
      h = 0;
    }
    cols[cols.length - 1]!.push(t);
    h += h > 0 ? add : cardHeight(t.columns);
  }
  return cols;
}

const colHeight = (col: LayoutTable[]) => col.reduce((s, t, i) => s + cardHeight(t.columns) + (i ? ROW_GAP : 0), 0);

/** Column slots from the centre out: 0, -1, +1, -2, +2 around the middle, kept inside 0..n-1. */
export function centreOut(n: number): number[] {
  const mid = Math.floor((n - 1) / 2);
  const out: number[] = [];
  for (let k = 0; out.length < n; k++) {
    const slot = mid + (k % 2 ? -Math.ceil(k / 2) : Math.ceil(k / 2));
    if (slot >= 0 && slot < n && !out.includes(slot)) out.push(slot);
  }
  return out;
}

function build(tables: LayoutTable[], links: LayoutLink[], target: number): Layout {
  const order = areaOrder(tables, links);
  const hubAt = order.indexOf(findHub(order, tables, links));
  const cards: Record<string, Box> = {};
  const areas: Layout["areas"] = [];
  let x = 0;
  order.forEach((id, i) => {
    const filled = fillColumns(
      orderInArea(
        tables.filter((t) => t.area === id),
        links,
      ),
      target,
    );
    // Fill nearest the middle first: right to left for groups on the left, from the centre out for the middle one.
    let placed: LayoutTable[][];
    if (i < hubAt) placed = [...filled].reverse();
    else if (i > hubAt) placed = filled;
    else {
      placed = new Array<LayoutTable[]>(filled.length);
      centreOut(filled.length).forEach((slot, k) => (placed[slot] = filled[k]!));
    }
    const start = x;
    placed.forEach((col, k) => {
      let y = AREA_HEAD;
      for (const t of col) {
        cards[t.name] = { x: start + k * (CARD_W + COL_GAP), y, w: CARD_W, h: cardHeight(t.columns) };
        y += cardHeight(t.columns) + ROW_GAP;
      }
    });
    const w = placed.length * CARD_W + (placed.length - 1) * COL_GAP;
    const h = Math.max(...placed.map(colHeight));
    areas.push({ id, label: AREAS.find((a) => a.id === id)!.label, box: { x: start, y: 0, w, h: h + AREA_HEAD } });
    x = start + w + AREA_GAP;
  });
  const bounds = areas.length ? { x: 0, y: 0, w: x - AREA_GAP, h: Math.max(...areas.map((a) => a.box.h)) } : { x: 0, y: 0, w: 0, h: 0 };
  return { cards, areas, bounds };
}

function findHub(order: AreaId[], tables: LayoutTable[], links: LayoutLink[]): AreaId {
  const w = areaWeights(tables, links);
  const total = (a: string) => order.reduce((s, b) => s + (w.get(`${a}|${b}`) ?? 0), 0);
  return [...order].sort((a, b) => total(b) - total(a) || AREAS.findIndex((x) => x.id === a) - AREAS.findIndex((x) => x.id === b))[0]!;
}

/** The layout whose width to height is nearest `aspect` (a wide screen's), trying column heights from the tallest card up. */
export function layoutMap(tables: LayoutTable[], links: LayoutLink[], aspect = 1.8): Layout {
  if (tables.length === 0) return { cards: {}, areas: [], bounds: { x: 0, y: 0, w: 0, h: 0 } };
  const tallest = Math.max(...tables.map((t) => cardHeight(t.columns)));
  const sum = tables.reduce((s, t) => s + cardHeight(t.columns) + ROW_GAP, 0);
  let best: Layout | null = null;
  let bestScore = Infinity;
  for (let target = tallest; target <= Math.max(tallest, sum); target += 40) {
    const l = build(tables, links, target);
    const score = Math.abs(Math.log(l.bounds.w / Math.max(1, l.bounds.h) / aspect));
    if (score < bestScore - 1e-9) {
      best = l;
      bestScore = score;
    }
    if (l.bounds.w / Math.max(1, l.bounds.h) < aspect / 2) break;
  }
  return best!;
}
