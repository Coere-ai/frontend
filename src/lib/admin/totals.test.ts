import assert from "node:assert/strict";
import { test } from "node:test";

import { confirmedSignUps, dailySeries, num, sumDaily, toTotals, topBy } from "./totals";

const NOW = Date.parse("2026-11-03T12:00:00Z");

const rows = [
  { day: "2026-11-01", new_users: 2, input_tokens: "1000", output_tokens: 500, cost_micros: "2500000", tokens_saved: 9000, context_imports: 3, transfers: 1, requests: 4 },
  { day: "2026-11-03", new_users: 1, new_orgs: 1, input_tokens: 10, output_tokens: 5, cost_micros: 1, tokens_saved: null },
  { day: "2026-09-01", new_users: 5, cost_micros: 7, extractions: "4", cori_chats: 6, action_runs: 2 },
];

test("bigint columns that arrive as strings still add up", () => {
  assert.equal(num("2500000"), 2_500_000);
  assert.equal(num(null), 0);
  assert.equal(num("x"), 0);
});

test("the daily series is zero filled and counts input plus output as tokens used", () => {
  const s = dailySeries(rows, 3, NOW);
  assert.deepEqual(s.map((d) => d.date), ["2026-11-01", "2026-11-02", "2026-11-03"]);
  assert.equal(s[0]?.tokensUsed, 1500);
  assert.equal(s[0]?.costMicros, 2_500_000);
  assert.equal(s[1]?.newUsers, 0);
  assert.equal(s[2]?.newOrgs, 1);
});

test("sign ups by day are confirmed sign ups, the number Statistics counts (admin/M7)", () => {
  assert.deepEqual(confirmedSignUps(rows, 3, NOW), [
    { date: "2026-11-01", count: 2 },
    { date: "2026-11-02", count: 0 },
    { date: "2026-11-03", count: 1 },
  ]);
});

test("lifetime totals add every row, old days included", () => {
  const t = sumDaily(rows);
  assert.equal(t.newUsers, 8);
  assert.equal(t.costMicros, 2_500_008);
  assert.equal(t.tokensUsed, 1515);
  assert.equal(t.tokensSaved, 9000);
  assert.equal(t.requests, 4);
  assert.equal("date" in t, false);
});

test("top rows are the largest, ties by name, zeros left out", () => {
  const people = [
    { name: "b", saved: 5 },
    { name: "a", saved: 5 },
    { name: "c", saved: 9 },
    { name: "d", saved: 0 },
  ];
  assert.deepEqual(topBy(people, (p) => p.saved, 2).map((p) => p.name), ["c", "a"]);
  assert.equal(topBy(people, (p) => p.saved).length, 3);
});

test("a totals row becomes the detail page's figures, and a missing one reads zero", () => {
  const t = toTotals({ input_tokens: "10", output_tokens: 5, cost_micros: "70", cori_chats: 2, storage_bytes: "4096" });
  assert.equal(t.tokensUsed, 15);
  assert.equal(t.costMicros, 70);
  assert.equal(t.coriChats, 2);
  assert.equal(t.storageBytes, 4096);
  assert.equal(toTotals(null).memories, 0);
});

test("every flow daily_totals keeps is read, extractions, Cori chats and actions included (admin/A7)", () => {
  const t = sumDaily(rows);
  assert.deepEqual([t.extractions, t.coriChats, t.actionRuns], [4, 6, 2]);
  const s = dailySeries([{ day: "2026-11-03", extractions: 1, cori_chats: 2, action_runs: 3 }], 1, NOW);
  assert.deepEqual([s[0]?.extractions, s[0]?.coriChats, s[0]?.actionRuns], [1, 2, 3]);
});
