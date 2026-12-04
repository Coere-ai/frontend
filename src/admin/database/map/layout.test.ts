import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { parseOpenApi } from "@/lib/admin/db/openapi";

import { areaOf, KNOWN_TABLES } from "../areas";
import { orthPath, routeEdges, rowY } from "./edges";
import { areaOrder, cardHeight, centreOut, COL_GAP, layoutMap, type Box, type LayoutTable } from "./layout";

// The map's layout and lines, over the whole schema as the migrations make
// it (the fake Supabase's recorded description) and over small cases.

const ROOT = join(import.meta.dirname, "..", "..", "..", "..");

/** Every public table in supabase/schema.sql. */
function schemaTables(): string[] {
  const sql = readFileSync(join(ROOT, "supabase", "schema.sql"), "utf8");
  return [...new Set([...sql.matchAll(/create table (?:if not exists )?public\.([a-z_][a-z0-9_]*)/g)].map((m) => m[1]!))].sort();
}

test("every table the migrations make has an area and a line about it, and no other", () => {
  assert.deepEqual(Object.keys(KNOWN_TABLES).sort(), schemaTables());
  for (const [name, t] of Object.entries(KNOWN_TABLES)) assert.ok(t.about.length > 8 && !/[—–]/.test(t.about), name);
  assert.equal(areaOf("growth_new_thing"), "activity");
  assert.equal(areaOf("something_else"), "other");
});

/** The whole schema: tables from schema.sql with their column counts from the recorded description of a few, and the links between them. */
const doc = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "lib", "admin", "db", "fixtures", "openapi.json"), "utf8"));
const small = parseOpenApi(doc);
const tables: LayoutTable[] = schemaTables().map((name) => ({ name, area: areaOf(name), columns: small.tables.find((t) => t.name === name)?.columns.length ?? 6 + (name.length % 9) }));
const links = [
  ...small.relations.map((r) => ({ from: r.from, to: r.to })),
  ...["usage_daily", "usage_monthly", "devices", "memory_files", "org_members", "growth_signups", "activity_daily_user", "security_events"].map((from) => ({ from, to: "profiles" })),
  { from: "org_members", to: "organizations" },
  { from: "email_log", to: "email_campaigns" },
];

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test("the layout places every table once, with no two cards overlapping", () => {
  const l = layoutMap(tables, links);
  assert.equal(Object.keys(l.cards).length, tables.length);
  const boxes = Object.values(l.cards);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i]!, boxes[j]!), `${i} ${j}`);
  for (const t of tables) assert.equal(l.cards[t.name]!.h, cardHeight(t.columns));
});

test("each group holds only its own tables, side by side, and the map is about as wide as a screen", () => {
  const l = layoutMap(tables, links);
  for (const a of l.areas) {
    for (const t of tables.filter((x) => x.area === a.id)) {
      const c = l.cards[t.name]!;
      assert.ok(c.x >= a.box.x && c.x + c.w <= a.box.x + a.box.w && c.y + c.h <= a.box.y + a.box.h, `${t.name} in ${a.id}`);
    }
  }
  const xs = l.areas.map((a) => a.box.x);
  assert.deepEqual(xs, [...xs].sort((p, q) => p - q));
  const ratio = l.bounds.w / l.bounds.h;
  assert.ok(ratio > 1.2 && ratio < 3.5, String(ratio));
});

test("accounts, the busiest group, sits in the middle with profiles in its centre column", () => {
  const order = areaOrder(tables, links);
  const at = order.indexOf("accounts");
  assert.ok(at > 0 && at < order.length - 1, order.join(","));
  const l = layoutMap(tables, links);
  const box = l.areas.find((a) => a.id === "accounts")!.box;
  const p = l.cards.profiles!;
  assert.equal(p.y, l.cards.profiles!.y);
  assert.ok(Math.abs(p.x + p.w / 2 - (box.x + box.w / 2)) <= (p.w + COL_GAP) / 2 + 1);
  assert.deepEqual(centreOut(1), [0]);
  assert.deepEqual(centreOut(4), [1, 0, 2, 3]);
});

test("the layout is the same every time", () => {
  assert.deepEqual(layoutMap(tables, links), layoutMap([...tables].reverse(), links));
});

test("a line leaves the source's row on the side facing the target and enters the target's row", () => {
  const cards = { a: { x: 0, y: 0, w: 200, h: 300 }, b: { x: 400, y: 100, w: 200, h: 300 }, c: { x: 0, y: 400, w: 200, h: 200 } };
  const at: Record<string, number> = { "a.user_id": 2, "b.id": 0, "c.a_id": 1, "a.id": 0 };
  const idx = (t: string, c: string) => at[`${t}.${c}`] ?? -1;
  const [ab, ca] = routeEdges(
    [
      { id: "1", from: "a", fromColumn: "user_id", to: "b", toColumn: "id" },
      { id: "2", from: "c", fromColumn: "a_id", to: "a", toColumn: "id" },
      { id: "3", from: "a", fromColumn: "nope", to: "b", toColumn: "id" },
    ],
    cards,
    idx,
  );
  assert.deepEqual([ab!.sx, ab!.sy, ab!.ex, ab!.ey], [200, rowY(cards.a, 2), 400, rowY(cards.b, 0)]);
  assert.match(ab!.d, /^M200 105H373Q382 /);
  // Stacked in one column: a loop out to the right of both.
  assert.deepEqual([ca!.sx, ca!.ex], [200, 200]);
  assert.match(ca!.d, /H\d+Q2\d\d/);
});

test("lines into one key get their own lanes, the farthest outermost", () => {
  const cards: Record<string, Box> = { hub: { x: 1000, y: 0, w: 200, h: 100 } };
  const edges = [0, 1, 2, 3].map((i) => {
    cards[`t${i}`] = { x: 0, y: 40 + i * 300, w: 200, h: 100 };
    return { id: `e${i}`, from: `t${i}`, fromColumn: "user_id", to: "hub", toColumn: "id" };
  });
  const routed = routeEdges(edges, cards, () => 0);
  const lane = (d: string) => Number(/Q([\d.]+) /.exec(d)?.[1]);
  const xs = routed.map((e) => lane(e.d));
  assert.equal(new Set(xs).size, 4);
  assert.ok(xs[3]! < xs[0]!, xs.join(","));
  assert.ok(xs.every((x) => x > 200 && x < 1000));
});

test("a level line is one straight run and corners stay inside their runs", () => {
  assert.equal(orthPath(0, 50, 100, 200, 50), "M0 50H200");
  assert.equal(orthPath(0, 0, 100, 200, 4), "M0 0H98Q100 0 100 2V2Q100 4 102 4H200");
});
