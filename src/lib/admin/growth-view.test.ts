import assert from "node:assert/strict";
import { test } from "node:test";

import { toGrowthSeries, toTimings } from "./growth-rows";
import {
  bucketLabel,
  bucketTick,
  cohortWidth,
  costPerAccount,
  daysText,
  growthTone,
  growthWords,
  hoursText,
  monthName,
  quietPoint,
  quietWeek,
  trimLeading,
  msText,
  pct,
  ratioText,
  signedCount,
  signedPct,
  stickiness,
  sumOf,
  timingsForAll,
  waitText,
  weeklyTotals,
} from "./growth-view";
import { toCohorts, toRetentionWeeks } from "./retention-rows";

test("shares read as whole percents, with words for nothing to divide by", () => {
  assert.equal(pct(0.124), "12%");
  assert.equal(pct(0.001), "under 1%");
  assert.equal(pct(0), "0%");
  assert.equal(pct(1), "100%");
  assert.equal(pct(null), "None yet");
  assert.equal(pct(null, "No installs yet"), "No installs yet");
  assert.equal(pct(Number.NaN), "None yet");
});

test("growth reads signed for the tile and in words for its line", () => {
  assert.equal(signedPct(0.12), "+12%");
  assert.equal(signedPct(-0.04), "−4%");
  assert.equal(signedPct(0.001), "0%");
  assert.equal(signedPct(null), "None");
  assert.equal(growthWords(0.12, "the week before", "No week before to compare"), "Up 12% on the week before");
  assert.equal(growthWords(-0.5, "October", "x"), "Down 50% on October");
  assert.equal(growthWords(0, "the week before", "x"), "Level with the week before");
  assert.equal(growthWords(null, "the week before", "No week before to compare"), "No week before to compare");
  assert.equal(growthTone(0.2), "up");
  assert.equal(growthTone(-0.2), "down");
  assert.equal(growthTone(0.004), "flat");
  assert.equal(growthTone(null), "flat");
});

test("hours, timings, days and waits read the way a person says them", () => {
  assert.equal(hoursText(0), "0 minutes");
  assert.equal(hoursText(60), "1 minute");
  assert.equal(hoursText(2700), "45 minutes");
  assert.equal(hoursText(3600), "1 hour");
  assert.equal(hoursText(12_600), "3.5 hours");
  // 1,000,000 original tokens is about 52.5 hours (docs/accounts.md 15).
  assert.equal(hoursText(Math.round((1_000_000 * 45) / 238)), "52.5 hours");
  assert.equal(hoursText(3600 * 1204.4), "1,204 hours");
  assert.equal(msText(null), "None");
  assert.equal(msText(849.6), "850 ms");
  assert.equal(msText(1440), "1.4 s");
  assert.equal(msText(12_400), "12 s");
  assert.equal(msText(150_000), "2.5 min");
  assert.equal(daysText(null), "None yet");
  assert.equal(daysText(1), "1 day");
  assert.equal(daysText(0.46), "0.5 days");
  assert.equal(daysText(42.4), "42 days");
  assert.equal(waitText(0.75), "45 minutes");
  assert.equal(waitText(6.5), "6.5 hours");
  assert.equal(waitText(76.8), "3.2 days");
  assert.equal(waitText(null), "None yet");
  assert.equal(ratioText(0.0812), "0.08");
  assert.equal(ratioText(null, "No losses yet"), "No losses yet");
  assert.equal(signedCount(12), "+12");
  assert.equal(signedCount(-3), "−3");
  assert.equal(signedCount(0), "0");
});

test("buckets name their day, week or month", () => {
  assert.equal(bucketLabel("2026-12-03", "day"), "Dec 3");
  assert.equal(bucketLabel("2026-11-30", "week"), "Week of Nov 30");
  assert.equal(bucketLabel("2026-11-01", "month"), "Nov 2026");
  assert.equal(bucketTick("2026-12-03", "day"), "12/3");
  assert.equal(bucketTick("2026-11-01", "month"), "Nov");
  assert.equal(bucketTick("2027-01-01", "month"), "2027");
  assert.equal(monthName("2026-11-01"), "November 2026");
  assert.equal(monthName(""), "");
});

test("cost per account divides each bucket by the people of its own length", () => {
  const series = toGrowthSeries([
    { bucket: "2026-11-30", ai_cost_micros: 9_000_000, seen: 30, dau: 4, wau: 12, mau: 20 },
    { bucket: "2026-12-07", ai_cost_micros: 5_000_000, seen: 0, dau: 0, wau: 0, mau: 0 },
  ]);
  assert.deepEqual(costPerAccount(series, "week"), [
    { bucket: "2026-11-30", perSeen: 300_000, perActive: 750_000 },
    { bucket: "2026-12-07", perSeen: 0, perActive: 0 },
  ]);
  assert.equal(costPerAccount(series, "day")[0]!.perActive, 2_250_000);
  assert.equal(costPerAccount(series, "month")[0]!.perActive, 450_000);
  assert.deepEqual(stickiness(series), [0.2, 0]);
  assert.equal(sumOf(series, (p) => p.aiCostMicros), 14_000_000);
});

test("the timing table keeps every AI together, in its fixed order", () => {
  const rows = toTimings([
    { kind: "memory_build", ai: "all", runs: 2 },
    { kind: "chat_save", ai: "claude", runs: 5 },
    { kind: "chat_save", ai: "all", runs: 9 },
    { kind: "transfer", ai: "all", runs: 1 },
  ]);
  assert.deepEqual(timingsForAll(rows).map((r) => [r.kind, r.runs]), [["chat_save", 9], ["memory_build", 2], ["transfer", 1]]);
  assert.deepEqual(timingsForAll([]), []);
});

test("the cohort grid is as wide as its oldest cohort, and the weeks add up", () => {
  const cohorts = toCohorts([
    { cohort: "2026-11-02", week_n: 0, size: 4, active: 4 },
    { cohort: "2026-11-02", week_n: 1, size: 4, active: 2 },
    { cohort: "2026-11-02", week_n: 2, size: 4, active: 1 },
    { cohort: "2026-11-09", week_n: 0, size: 2, active: 1 },
  ]);
  assert.equal(cohortWidth(cohorts), 3);
  assert.equal(cohortWidth([]), 0);
  const weeks = toRetentionWeeks([
    { week: "2026-11-23", joins: 5, deleted: 1, uninstalled: 2, went_inactive: 1, resurrected: 1, net_accounts: 4, net_active: 5 },
    { week: "2026-11-30", joins: 3, deleted: 0, uninstalled: 1, went_inactive: 2, resurrected: 0, net_accounts: 3, net_active: 1 },
  ]);
  assert.deepEqual(weeklyTotals(weeks), { joins: 8, deleted: 1, uninstalled: 3, wentInactive: 3, resurrected: 1, netAccounts: 7, netActive: 6 });
});

test("charts open on the first bucket with something in it", () => {
  const series = toGrowthSeries([{ bucket: "2026-10-05" }, { bucket: "2026-10-12", new_users: 2 }, { bucket: "2026-10-19" }]);
  assert.deepEqual(trimLeading(series, quietPoint).map((p) => p.bucket), ["2026-10-12", "2026-10-19"]);
  assert.deepEqual(trimLeading(toGrowthSeries([{ bucket: "2026-10-05" }]), quietPoint), []);
  const weeks = toRetentionWeeks([{ week: "2026-10-05" }, { week: "2026-10-12", uninstalls: 1 }]);
  assert.deepEqual(trimLeading(weeks, quietWeek).map((w) => w.week), ["2026-10-12"]);
  assert.equal(trimLeading([1, 0, 2], (n) => n === 0).length, 3);
});
