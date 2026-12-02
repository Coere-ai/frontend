import assert from "node:assert/strict";
import { test } from "node:test";

import {
  batchShare,
  CHART_MODELS,
  KIND_ALL_DAYS,
  kindSplit,
  kindStart,
  modelDayLines,
  modelName,
  monthCompare,
  parseCostRange,
  percentChange,
  rangeStart,
  shareText,
  sortAccounts,
  sumFromDay,
  toAccountUsage,
  toKindUsage,
  toModelUsage,
  totalUsage,
} from "./cost";

const NOW = Date.parse("2026-11-04T23:30:00Z");

test("a range starts on its first UTC day", () => {
  assert.equal(rangeStart("today", NOW), "2026-11-04");
  assert.equal(rangeStart("month", NOW), "2026-11-01");
  assert.equal(rangeStart("30d", NOW), "2026-10-06");
  assert.equal(rangeStart("all", NOW), null);
});

test("a range crosses the UTC day, not the local one", () => {
  // 20:30 in New York on the 4th is already the 5th in UTC.
  assert.equal(rangeStart("today", Date.parse("2026-11-04T20:30:00-05:00")), "2026-11-05");
  assert.equal(rangeStart("month", Date.parse("2026-11-30T23:59:59-08:00")), "2026-12-01");
  assert.equal(rangeStart("30d", Date.parse("2026-03-01T00:00:00Z")), "2026-01-31");
});

test("an unknown range reads as the last 30 days", () => {
  assert.equal(parseCostRange("month"), "month");
  assert.equal(parseCostRange("all"), "all");
  assert.equal(parseCostRange("year"), "30d");
  assert.equal(parseCostRange(null), "30d");
});

const MODELS = [
  { model: "claude-haiku-5-5", requests: "40", input_tokens: "1000", output_tokens: 200, cache_write_tokens: 50, cache_read_tokens: "4000", cost_micros: "300" },
  { model: "claude-opus-5-5", requests: 2, input_tokens: 10, output_tokens: 5, cache_write_tokens: 0, cache_read_tokens: 0, cost_micros: 900 },
  { model: "", requests: 1, input_tokens: 0, output_tokens: 0, cache_write_tokens: 0, cache_read_tokens: 0, cost_micros: 300 },
];

test("models come out with every count as a number, largest cost first", () => {
  const out = toModelUsage(MODELS);
  assert.deepEqual(out.map((m) => m.model), ["claude-opus-5-5", "claude-haiku-5-5", ""]);
  assert.deepEqual(out[1], { model: "claude-haiku-5-5", requests: 40, inputTokens: 1000, outputTokens: 200, cacheWriteTokens: 50, cacheReadTokens: 4000, costMicros: 300 });
});

test("the total row adds every model", () => {
  assert.deepEqual(totalUsage(toModelUsage(MODELS)), { requests: 43, inputTokens: 1010, outputTokens: 205, cacheWriteTokens: 50, cacheReadTokens: 4000, costMicros: 1500 });
  assert.deepEqual(totalUsage([]), { requests: 0, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, costMicros: 0 });
});

const ACCOUNTS = toAccountUsage([
  { user_id: "a", email: "a@x.com", requests: 5, input_tokens: 100, output_tokens: 0, cache_write_tokens: 0, cache_read_tokens: 0, cost_micros: 500, monthly_limit_micros: "5000000", month_cost_micros: "200", daily_limit_micros: null, first_build_done: true, first_build_limit_micros: "10000000" },
  { user_id: "b", email: null, requests: 50, input_tokens: 10, output_tokens: 10, cache_write_tokens: 9, cache_read_tokens: 9, cost_micros: 100, monthly_limit_micros: 5000000, month_cost_micros: 0, first_build_done: false, first_build_limit_micros: 10000000, first_build_cost_micros: 100 },
  { user_id: "c", email: "c@x.com", requests: 1, input_tokens: 900, output_tokens: 100, cache_write_tokens: 0, cache_read_tokens: 0, cost_micros: 100, monthly_limit_micros: 5000000, month_cost_micros: 100, daily_limit_micros: "2000000", day_cost_micros: 100, first_build_done: true },
  { user_id: null, email: "gone", requests: 9, cost_micros: 9 },
], new Map([["a", "ada"], ["b", null]]));

test("accounts count input plus output as tokens and keep their limits and spend", () => {
  assert.equal(ACCOUNTS.length, 3);
  assert.deepEqual(
    ACCOUNTS.map((a) => [a.id, a.tokens, a.spend.monthCostMicros, a.spend.dailyLimitMicros, a.spend.firstBuildDone, a.spend.firstBuildCostMicros]),
    [["a", 100, 200, null, true, 0], ["b", 20, 0, null, false, 100], ["c", 1000, 100, 2_000_000, true, 0]],
  );
});

test("accounts are named by username, never by the email the database sends", () => {
  assert.deepEqual(ACCOUNTS.map((a) => a.username), ["ada", null, null]);
  assert.equal(ACCOUNTS.some((a) => "email" in a), false);
});

test("accounts sort by cost, tokens or requests, ties by cost then id", () => {
  assert.deepEqual(sortAccounts(ACCOUNTS, "cost").map((a) => a.id), ["a", "b", "c"]);
  assert.deepEqual(sortAccounts(ACCOUNTS, "tokens").map((a) => a.id), ["c", "a", "b"]);
  assert.deepEqual(sortAccounts(ACCOUNTS, "requests").map((a) => a.id), ["b", "a", "c"]);
  assert.deepEqual(sortAccounts(ACCOUNTS, "requests", 1).map((a) => a.id), ["b"]);
});

test("this month adds the days from the first", () => {
  const days = [
    { date: "2026-10-31", count: 7 },
    { date: "2026-11-01", count: 2 },
    { date: "2026-11-03", count: 3 },
  ];
  assert.equal(sumFromDay(days, "2026-11-01"), 5);
});

// Spending ------------------------------------------------------------------------------

test("kinds come out named, largest cost first", () => {
  const out = toKindUsage([
    { kind: "message", requests: "10", input_tokens: 100, output_tokens: "20", cost_micros: "900" },
    { kind: "batch_result", requests: 4, input_tokens: 50, output_tokens: 5, cost_micros: 300 },
    { kind: "count_tokens", requests: 7, cost_micros: 0 },
    { kind: "jev", requests: 7, cost_micros: 0 },
  ]);
  assert.deepEqual(out.map((k) => [k.kind, k.label, k.requests, k.costMicros]), [
    ["message", "Messages", 10, 900],
    ["batch_result", "Batch results", 4, 300],
    ["count_tokens", "Token counts", 7, 0],
    ["jev", "Jev classifier", 7, 0],
  ]);
});

test("the batch share is the batch results' part of cost and of calls", () => {
  const kinds = toKindUsage([
    { kind: "message", requests: 30, cost_micros: 900 },
    { kind: "batch_result", requests: 10, cost_micros: 100 },
  ]);
  assert.deepEqual(batchShare(kinds), { costMicros: 100, requests: 10, costShare: 0.1, requestShare: 0.25 });
  assert.deepEqual(batchShare([]), { costMicros: 0, requests: 0, costShare: null, requestShare: null });
  assert.equal(shareText(0.1), "10%");
  assert.equal(shareText(0.004), "under 1%");
  assert.equal(shareText(0), "0%");
  assert.equal(shareText(null), "No calls");
});

test("this month is held against the same days of last month", () => {
  const days = [
    { date: "2026-11-01", count: 100 },
    { date: "2026-11-04", count: 50 },
    { date: "2026-11-05", count: 999 },
    { date: "2026-11-30", count: 7 },
    { date: "2026-12-01", count: 10 },
    { date: "2026-12-03", count: 20 },
    { date: "2026-12-04", count: 30 },
  ];
  assert.deepEqual(monthCompare(days, Date.parse("2026-12-04T18:00:00Z")), {
    monthMicros: 60,
    lastSameDaysMicros: 150,
    lastMonthMicros: 1156,
    todayMicros: 30,
    yesterdayMicros: 20,
  });
});

test("on the 31st the same days of a 30 day month are the whole month", () => {
  const days = [
    { date: "2026-12-31", count: 5 },
    { date: "2026-11-30", count: 40 },
    { date: "2026-11-01", count: 2 },
  ];
  const m = monthCompare(days, Date.parse("2026-12-31T01:00:00Z"));
  assert.equal(m.lastSameDaysMicros, 42);
  assert.equal(m.lastMonthMicros, 42);
  // Yesterday across a month: January 1st's yesterday is December 31st.
  assert.equal(monthCompare(days, Date.parse("2027-01-01T01:00:00Z")).yesterdayMicros, 5);
});

test("a change reads as a signed whole percent, or nothing when there was none before", () => {
  assert.deepEqual(percentChange(112, 100), { change: "+12%", tone: "up" });
  assert.deepEqual(percentChange(92, 100), { change: "−8%", tone: "down" });
  assert.deepEqual(percentChange(100, 100), { change: "0%", tone: "flat" });
  assert.deepEqual(percentChange(50, 0), { tone: "flat" });
});

test("each model gets a line over every day, largest first, the rest folded into Other", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const rows = [
    { day: "2026-12-04", model: "claude-haiku-5-5", cost_micros: 10 },
    { day: "2026-12-02", model: "claude-opus-5-5", cost_micros: "500" },
    { day: "2026-12-03", model: "claude-haiku-5-5", cost_micros: 5 },
    { day: "2026-11-01", model: "claude-sonnet-5-5", cost_micros: 9999 },
    { day: "2026-12-03", model: "jev-1.14.0", cost_micros: 0 },
  ];
  const lines = modelDayLines(rows, 3, now, modelName);
  assert.deepEqual(lines.map((l) => [l.model, l.label]), [
    ["claude-opus-5-5", "Claude Opus 5.5"],
    ["claude-haiku-5-5", "Claude Haiku 5.5"],
  ]);
  assert.deepEqual(lines[1]!.points, [
    { date: "2026-12-02", count: 0 },
    { date: "2026-12-03", count: 5 },
    { date: "2026-12-04", count: 10 },
  ]);
});

test("the five largest models each get a line, and the rest add up into one Other line", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  assert.equal(CHART_MODELS, 5);
  const rows = Array.from({ length: CHART_MODELS + 2 }, (_, i) => ({ day: "2026-12-04", model: `m${i}`, cost_micros: 100 - i }));
  const lines = modelDayLines(rows, 1, now);
  assert.deepEqual(lines.map((l) => l.model), ["m0", "m1", "m2", "m3", "m4", "other"]);
  assert.deepEqual(lines.at(-1), { model: "other", label: "Other", points: [{ date: "2026-12-04", count: 95 + 94 }] });
  assert.equal(modelName(""), "Charged reservations");
});

test("six models draw five lines and Other, which holds only the sixth", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const rows = Array.from({ length: 6 }, (_, i) => ({ day: "2026-12-04", model: `m${i}`, cost_micros: 60 - i }));
  const lines = modelDayLines(rows, 1, now);
  assert.deepEqual(lines.map((l) => l.model), ["m0", "m1", "m2", "m3", "m4", "other"]);
  assert.equal(lines.at(-1)!.points[0]!.count, 55);
});

test("five models or fewer draw no Other line", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const rows = Array.from({ length: CHART_MODELS }, (_, i) => ({ day: "2026-12-04", model: `m${i}`, cost_micros: 50 - i }));
  assert.deepEqual(modelDayLines(rows, 1, now).map((l) => l.model), ["m0", "m1", "m2", "m3", "m4"]);
});

test("the split by kind reads its range's first day, and all time only its last days", () => {
  assert.equal(kindStart("2026-11-01", NOW), "2026-11-01");
  assert.equal(KIND_ALL_DAYS, 90);
  // 2026-11-04 and the 89 days before it.
  assert.equal(kindStart(null, NOW), "2026-08-07");
  assert.equal(kindStart(rangeStart("all", NOW), NOW), "2026-08-07");
});

test("the split by kind is optional: any failed read leaves it null and says why", () => {
  const rows = [{ kind: "message", requests: 2, input_tokens: 1, output_tokens: 1, cost_micros: 10 }];
  assert.deepEqual(kindSplit({ data: rows, error: null }), { byKind: toKindUsage(rows), kindState: "ok" });
  assert.deepEqual(kindSplit({ data: null, error: null }), { byKind: [], kindState: "ok" });
  assert.deepEqual(kindSplit({ data: null, error: { code: "PGRST202" } }), { byKind: null, kindState: "missing" });
  assert.deepEqual(kindSplit({ data: null, error: { code: "42883" } }), { byKind: null, kindState: "missing" });
  // A statement timeout, or anything else, must not fail the whole page.
  assert.deepEqual(kindSplit({ data: null, error: { code: "57014" } }), { byKind: null, kindState: "failed" });
  assert.deepEqual(kindSplit({ data: null, error: { code: null } }), { byKind: null, kindState: "failed" });
});
