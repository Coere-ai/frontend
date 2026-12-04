import assert from "node:assert/strict";
import { test } from "node:test";

import { hourLines, modelName } from "./cost";
import { bucketName, bucketPoints, costView, defaultGrain, grainOptions, rangeTitle, rangeWindow, seriesNames, spentFigures, spentWords, spendSeries } from "./cost-range";

const NOW = Date.parse("2026-12-04T18:00:00Z");

/** The owner's world: $4.75 on Nov 10 (Haiku $3.71, Sonnet $1.04), $2 on Nov 20, $1 yesterday and $0.50 today. */
const DAYS = [
  { day: "2026-11-10", cost_micros: 4_750_000 },
  { day: "2026-11-20", cost_micros: 2_000_000 },
  { day: "2026-12-03", cost_micros: 1_000_000 },
  { day: "2026-12-04", cost_micros: 500_000 },
];
const MODELS = [
  { day: "2026-11-10", model: "claude-haiku-5-5", cost_micros: 3_710_000 },
  { day: "2026-11-10", model: "claude-sonnet-5-5", cost_micros: 1_040_000 },
  { day: "2026-11-20", model: "claude-haiku-5-5", cost_micros: 2_000_000 },
  { day: "2026-12-03", model: "claude-haiku-5-5", cost_micros: 1_000_000 },
  { day: "2026-12-04", model: "claude-sonnet-5-5", cost_micros: 500_000 },
];
const points = DAYS.map((d) => ({ date: d.day, count: d.cost_micros }));

test("the title names the range, the month only for this month", () => {
  assert.deepEqual(rangeTitle("month", NOW), { main: "December", soft: "2026" });
  assert.deepEqual(rangeTitle("today", NOW), { main: "Today", soft: "Dec 4" });
  assert.deepEqual(rangeTitle("30d", NOW), { main: "Last 30 days" });
  assert.deepEqual(rangeTitle("all", NOW), { main: "All time" });
});

test("each range covers its own days and compares with the period before, all time with none", () => {
  assert.deepEqual(rangeWindow("today", null, NOW), { from: "2026-12-04", to: "2026-12-04", before: { from: "2026-12-03", to: "2026-12-03" } });
  assert.deepEqual(rangeWindow("month", null, NOW), { from: "2026-12-01", to: "2026-12-04", before: { from: "2026-11-01", to: "2026-11-04" } });
  assert.deepEqual(rangeWindow("30d", null, NOW), { from: "2026-11-05", to: "2026-12-04", before: { from: "2026-10-06", to: "2026-11-04" } });
  assert.deepEqual(rangeWindow("all", "2026-11-10", NOW), { from: "2026-11-10", to: "2026-12-04", before: null });
  assert.deepEqual(rangeWindow("all", null, NOW), { from: "2026-12-04", to: "2026-12-04", before: null });
  // The same days of a shorter month: March 31 against all of February.
  assert.deepEqual(rangeWindow("month", null, Date.parse("2027-03-31T09:00:00Z")).before, { from: "2027-02-01", to: "2027-02-28" });
});

test("Spent follows the range, with its comparison in a few words", () => {
  const all = spentFigures("all", points, NOW);
  assert.deepEqual(all, { micros: 8_250_000, beforeMicros: null, firstDay: "2026-11-10" });
  assert.deepEqual(spentWords("all", all, NOW), { line: "Since Nov 10" });

  const today = spentFigures("today", points, NOW);
  assert.deepEqual(today, { micros: 500_000, beforeMicros: 1_000_000, firstDay: null });
  assert.deepEqual(spentWords("today", today, NOW), { line: "Yesterday $1.00" });

  const month = spentFigures("month", points, NOW);
  assert.deepEqual(month, { micros: 1_500_000, beforeMicros: 0, firstDay: null });
  assert.deepEqual(spentWords("month", month, NOW), { against: "None in the same days of November" });

  const days30 = spentFigures("30d", points, NOW);
  assert.deepEqual(days30, { micros: 8_250_000, beforeMicros: 0, firstDay: null });
  assert.deepEqual(spentWords("30d", { ...days30, beforeMicros: 4_125_000 }, NOW), { change: "+100%", against: "vs the 30 days before" });
  assert.deepEqual(spentWords("today", { micros: 0, beforeMicros: 0, firstDay: null }, NOW), { line: "None yesterday" });
  assert.deepEqual(spentWords("all", { micros: 0, beforeMicros: null, firstDay: null }, NOW), {});
});

test("all time's chart starts at the first day with spend, with every day and each model", () => {
  const v = costView("all", DAYS, MODELS, null, NOW);
  assert.equal(v.chart.from, "2026-11-10");
  assert.equal(v.chart.to, "2026-12-04");
  assert.equal(v.chart.days.length, 25);
  assert.deepEqual(v.chart.days[0], { date: "2026-11-10", count: 4_750_000 });
  assert.equal(v.chart.days.reduce((s, d) => s + d.count, 0), 8_250_000);
  assert.deepEqual(v.chart.models.map((m) => [m.model, m.label, m.points[0]!.count]), [
    ["claude-haiku-5-5", modelName("claude-haiku-5-5"), 3_710_000],
    ["claude-sonnet-5-5", modelName("claude-sonnet-5-5"), 1_040_000],
  ]);
  assert.equal(v.spent.micros, 8_250_000);
  assert.equal(v.chart.hours, null);
});

test("the shorter ranges chart their own days only", () => {
  assert.deepEqual(costView("30d", DAYS, MODELS, null, NOW).chart.days.map((d) => d.date).slice(0, 2), ["2026-11-05", "2026-11-06"]);
  assert.equal(costView("30d", DAYS, MODELS, null, NOW).chart.days.length, 30);
  assert.equal(costView("month", DAYS, MODELS, null, NOW).chart.days.length, 4);
  const today = costView("today", DAYS, MODELS, null, NOW).chart;
  assert.deepEqual(today.days, [{ date: "2026-12-04", count: 500_000 }]);
  assert.deepEqual(today.models.map((m) => m.model), ["claude-sonnet-5-5"]);
  // An empty database: all time is today alone, with nothing in it.
  const none = costView("all", [], [], null, NOW);
  assert.deepEqual([none.chart.from, none.chart.days.length, none.spent.micros], ["2026-12-04", 1, 0]);
});

test("the default bucket follows the range and how much history all time has", () => {
  assert.equal(defaultGrain("today", 1, true), "hour");
  assert.equal(defaultGrain("today", 1, false), "day");
  assert.equal(defaultGrain("30d", 30, false), "day");
  assert.equal(defaultGrain("month", 4, false), "day");
  assert.equal(defaultGrain("all", 25, false), "day");
  assert.equal(defaultGrain("all", 92, false), "day");
  assert.equal(defaultGrain("all", 93, false), "week");
  assert.equal(defaultGrain("all", 900, false), "month");
  assert.deepEqual(grainOptions("today", 1, true), ["hour"]);
  assert.deepEqual(grainOptions("30d", 30, false), ["day", "week"]);
  assert.deepEqual(grainOptions("all", 25, false), ["day", "week"]);
  assert.deepEqual(grainOptions("all", 200, false), ["day", "week", "month"]);
});

test("weeks and months add up the days inside the range, the first bucket from the range's first day", () => {
  const days = [
    { date: "2026-11-05", count: 1 }, // a Thursday
    { date: "2026-11-08", count: 2 }, // Sunday, same week
    { date: "2026-11-09", count: 4 }, // Monday
    { date: "2026-12-01", count: 8 },
  ];
  assert.deepEqual(bucketPoints(days, "week", "2026-11-05"), [
    { date: "2026-11-05", count: 3 },
    { date: "2026-11-09", count: 4 },
    { date: "2026-11-30", count: 8 },
  ]);
  assert.deepEqual(bucketPoints(days, "month", "2026-11-05"), [
    { date: "2026-11-05", count: 7 },
    { date: "2026-12-01", count: 8 },
  ]);
  assert.deepEqual(bucketPoints(days, "day", "2026-11-05"), days);
  assert.deepEqual(bucketName("2026-11-09", "week"), { label: "Week of Nov 9", tick: "11/9" });
  assert.deepEqual(bucketName("2026-12-04T13", "hour"), { label: "1pm", tick: "1pm" });
});

test("today by hour comes from the day's calls, keyed by UTC hour", () => {
  const h = hourLines(
    [
      { created_at: "2026-12-04T09:15:00Z", model: "claude-haiku-5-5", cost_micros: 100 },
      { created_at: "2026-12-04T09:45:00+00:00", model: "claude-sonnet-5-5", cost_micros: 300 },
      { created_at: "2026-12-04T13:01:00Z", model: null, cost_micros: 50 },
    ],
    "2026-12-04",
  );
  assert.equal(h.total.length, 24);
  assert.deepEqual(h.total[9], { date: "2026-12-04T09", count: 400 });
  assert.deepEqual(h.total[13], { date: "2026-12-04T13", count: 50 });
  assert.deepEqual(h.models.map((m) => m.model), ["claude-sonnet-5-5", "claude-haiku-5-5", ""]);
  const view = costView("today", DAYS, MODELS, h, NOW);
  const s = spendSeries(view.chart, "hour");
  // The hours after now (18:00) are not drawn.
  assert.equal(s.keys.length, 19);
  assert.equal(s.keys.at(-1), "2026-12-04T18");
  assert.equal(s.total[9], 400);
  for (const m of s.models) assert.equal(m.values.length, 19);
  // Any other range ignores hours.
  assert.equal(costView("30d", DAYS, MODELS, h, NOW).chart.hours, null);
});

test("the chart's series line up across every model at each grain", () => {
  const chart = costView("all", DAYS, MODELS, null, NOW).chart;
  const week = spendSeries(chart, "week");
  assert.deepEqual(week.keys, ["2026-11-10", "2026-11-16", "2026-11-23", "2026-11-30"]);
  assert.deepEqual(week.total, [4_750_000, 2_000_000, 0, 1_500_000]);
  for (const m of week.models) assert.equal(m.values.length, week.keys.length);
  const month = spendSeries(chart, "month");
  assert.deepEqual(month.keys, ["2026-11-10", "2026-12-01"]);
  assert.deepEqual(month.models.find((m) => m.model === "claude-haiku-5-5")?.values, [5_710_000, 1_000_000]);
});

test("the bucket holding now says so far", () => {
  assert.deepEqual(seriesNames(["2026-11-23", "2026-11-30"], "week"), { labels: ["Week of Nov 23", "Week of Nov 30, so far"], ticks: ["11/23", "11/30"] });
  assert.deepEqual(seriesNames(["2026-12-04"], "day").labels, ["Dec 4, so far"]);
  assert.deepEqual(seriesNames(["2026-12-04T22", "2026-12-04T23"], "hour").labels, ["10pm", "11pm, so far"]);
});
