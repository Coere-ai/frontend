import assert from "node:assert/strict";
import { test } from "node:test";

import type { BrowserColumn, SchemaTable } from "@/lib/admin/db/types";

import { cellText, fieldStart, isLong, readableTime, toLocalInput } from "../browser/format";
import { searchSchema } from "./map-search";
import { fitBox, unionBox, visibleBox, zoomAt, MAX_K, MIN_K } from "./view-math";

// The camera, the map's search and how the grid writes a value.

test("zooming keeps the point under the cursor still, inside the limits", () => {
  const v = zoomAt({ x: 10, y: 20, k: 1 }, 300, 200, 2);
  // The world point under (300, 200) was (290, 180); it is still there.
  assert.deepEqual([(300 - v.x) / v.k, (200 - v.y) / v.k], [290, 180]);
  assert.equal(zoomAt({ x: 0, y: 0, k: 1 }, 0, 0, 100).k, MAX_K);
  assert.equal(zoomAt({ x: 0, y: 0, k: 1 }, 0, 0, 0.0001).k, MIN_K);
});

test("fitting centres a box with a margin, never past the largest zoom asked", () => {
  const v = fitBox({ x: 100, y: 100, w: 1000, h: 500 }, 1200, 800, 100);
  assert.equal(v.k, 1);
  assert.deepEqual([v.x, v.y], [100 - 100, 150 - 100]);
  const small = fitBox({ x: 0, y: 0, w: 4000, h: 1000 }, 1000, 800, 0);
  assert.equal(small.k, 0.25);
  assert.deepEqual(visibleBox(small, 1000, 800).w, 4000);
  assert.deepEqual(unionBox([{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: -5, w: 5, h: 5 }]), { x: 0, y: -5, w: 25, h: 15 });
});

const table = (name: string, cols: string[]): SchemaTable => ({
  name,
  comment: null,
  isTable: true,
  pk: [],
  columns: cols.map((c) => ({ name: c }) as BrowserColumn),
  rights: { read: true, update: false, insert: false, delete: false, why: { update: null, insert: null, delete: null } },
  rows: null,
  bytes: null,
  rls: null,
  policies: null,
});

test("search puts an exact table first, then names that start with it, then columns", () => {
  const tables = [table("trusted_devices", ["device_key"]), table("devices", ["id"]), table("device_codes", ["device_name"])];
  assert.deepEqual(
    searchSchema(tables, "devices").map((h) => h.table),
    ["devices", "trusted_devices"],
  );
  assert.deepEqual(searchSchema(tables, "device").map((h) => h.table).slice(0, 3), ["devices", "device_codes", "trusted_devices"]);
  assert.deepEqual(
    searchSchema(tables, "device_key").map((h) => `${h.table}.${h.column}`),
    ["trusted_devices.device_key"],
  );
  assert.deepEqual(searchSchema(tables, "  "), []);
});

const col = (kind: string) => ({ name: "x", kind }) as BrowserColumn;

test("the grid writes times readably, keeps the raw value, and masks", () => {
  assert.equal(readableTime("2026-12-04", "date"), "4 Dec 2026");
  assert.match(readableTime("2026-12-04T14:03:00Z"), /^\d{1,2} Dec 2026, \d{2}:\d{2}$/);
  assert.equal(readableTime("not a time"), "not a time");
  assert.deepEqual(cellText(col("timestamp"), "2026-12-04T14:03:00Z").title, "2026-12-04T14:03:00Z");
  assert.deepEqual(cellText(col("text"), null), { text: "NULL", quiet: true });
  assert.equal(cellText(col("text"), { $masked: "email", text: "ma••@fernhill.example" }).text, "ma••@fernhill.example");
  assert.equal(cellText(col("text"), { $cut: true, text: "abc", length: 900 }).text, "abc…");
  assert.equal(cellText(col("json"), { a: 1 }).text, '{"a":1}');
  assert.equal(isLong("x".repeat(80)), true);
  assert.equal(isLong("short"), false);
  assert.equal(isLong({ $masked: "email", text: "x" }), false);
});

test("the edit panel starts each field from the row's value", () => {
  assert.equal(fieldStart(col("boolean"), true), true);
  assert.equal(fieldStart(col("json"), { a: 1 }), '{\n  "a": 1\n}');
  assert.equal(fieldStart(col("integer"), 42), "42");
  assert.equal(fieldStart(col("text"), null), null);
  assert.match(toLocalInput("2026-12-04T14:03:09Z"), /^2026-12-0\dT\d{2}:\d{2}:09$/);
  assert.equal(toLocalInput("nope"), "");
});
