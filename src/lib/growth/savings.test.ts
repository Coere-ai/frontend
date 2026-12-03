import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { PGlite } from "@electric-sql/pglite";

import { bucketOf, quantileMs, TIMING_EDGES_MS, timeSavedSeconds, tokensSaved } from "./savings";

const HISTS: number[][] = [
  [0, 0, 4, 4, 0, 0, 0, 0, 0, 0, 0, 0],
  [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7],
  [3, 5, 8, 13, 21, 34, 21, 13, 8, 5, 3, 1],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 2],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
];

test("time saved reads the original context at 238 words a minute", () => {
  assert.equal(timeSavedSeconds((238 * 4) / 3), 60);
  assert.equal(timeSavedSeconds(1904), 360);
  assert.equal(timeSavedSeconds(1_000_000), 189076);
  assert.equal(timeSavedSeconds(-5), 0);
  assert.equal(tokensSaved(1200, 300), 900);
  assert.equal(tokensSaved(100, 300), 0);
});

test("the edges are the ones the extension sends", () => {
  assert.deepEqual([...TIMING_EDGES_MS], [0, 100, 250, 500, 1000, 2000, 4000, 8000, 15000, 30000, 60000, 120000]);
  assert.equal(bucketOf(0), 0);
  assert.equal(bucketOf(99), 0);
  assert.equal(bucketOf(100), 1);
  assert.equal(bucketOf(119_999), 10);
  assert.equal(bucketOf(500_000), 11);
});

test("quantiles interpolate inside the bucket", () => {
  assert.equal(quantileMs(HISTS[0], 0.5), 500);
  assert.equal(quantileMs(HISTS[0], 0.9), 900);
  assert.equal(quantileMs(HISTS[1], 0.5), 50);
  assert.equal(quantileMs(HISTS[2], 0.5), 120000);
  assert.equal(quantileMs(HISTS[5], 0.5), null);
  assert.equal(quantileMs([1, 2], 0.5), null);
});

test("the database answers the same quantiles and time saved", async () => {
  const sql = readFileSync(new URL("../../../supabase/migrations/20261210000000_growth.sql", import.meta.url), "utf8");
  const pick = (name: string) => {
    const start = sql.indexOf(`create or replace function public.${name}(`);
    const end = sql.indexOf("$$;", sql.indexOf("$$", sql.indexOf("as $$", start) + 5)) + 3;
    return sql.slice(start, end);
  };
  const db = await PGlite.create();
  try {
    await db.exec(pick("growth_hist_quantile"));
    await db.exec(pick("growth_time_saved_seconds"));
    for (const hist of HISTS) {
      for (const q of [0, 0.25, 0.5, 0.9, 1]) {
        const { rows } = await db.query<{ v: string | null }>("select public.growth_hist_quantile($1::bigint[], $2)::text as v", [hist, q]);
        const sqlValue = rows[0].v === null ? null : Number(rows[0].v);
        const ts = quantileMs(hist, q);
        assert.ok(sqlValue === ts || (sqlValue !== null && ts !== null && Math.abs(sqlValue - ts) < 1e-6), `${hist} at ${q}: ${sqlValue} against ${ts}`);
      }
    }
    for (const tokens of [0, 317.3333, 1904, 123456, 9_999_999]) {
      const { rows } = await db.query<{ v: string }>("select public.growth_time_saved_seconds($1)::text as v", [tokens]);
      assert.equal(Number(rows[0].v), timeSavedSeconds(tokens), String(tokens));
    }
  } finally {
    await db.close();
  }
});
