import assert from "node:assert/strict";
import { test } from "node:test";

import { heatColor, heatLegend, heatLevel, heatThresholds } from "./heat-scale";

test("nothing is level 0, and the rest split into four steps by value", () => {
  const values = [0, 1, 2, 3, 4, 5, 6, 7, 8, 0];
  const t = heatThresholds(values);
  assert.deepEqual(t, [2, 4, 6]);
  assert.deepEqual(values.map((v) => heatLevel(v, t)), [0, 1, 1, 2, 2, 3, 3, 4, 4, 0]);
});

test("one huge day does not wash the others into the lightest step", () => {
  const t = heatThresholds([1, 2, 3, 4, 5, 6, 7, 1000]);
  assert.equal(heatLevel(3, t), 2);
  assert.equal(heatLevel(1000, t), 4);
});

test("no data draws nothing, and a single value is the darkest step", () => {
  assert.deepEqual(heatThresholds([0, 0]), []);
  assert.equal(heatLevel(0, []), 0);
  assert.equal(heatLevel(5, heatThresholds([5])), 1);
  assert.equal(heatLevel(5, []), 4);
});

test("bad numbers are nothing", () => {
  assert.equal(heatLevel(Number.NaN, [1, 2, 3]), 0);
  assert.equal(heatLevel(-4, [1, 2, 3]), 0);
});

test("each step is a token, never a computed colour", () => {
  assert.equal(heatColor(0), "var(--color-heat-0)");
  assert.equal(heatColor(4), "var(--color-heat-4)");
});

const words = (t: number[]) => heatLegend(t, String).map((s) => s.words);

test("the legend names each step's range", () => {
  assert.deepEqual(words([2, 4, 6]), ["None", "Up to 2", "Up to 4", "Up to 6", "More than 6"]);
  assert.deepEqual(heatLegend([2, 4, 6], String).map((s) => s.level), [0, 1, 2, 3, 4]);
  assert.deepEqual(words([]), ["None"]);
});

test("a legend over equal values names each step once, and only the steps that can be drawn", () => {
  // Every active day has one chat: the cuts are all 1, so levels 2 and 3 are never drawn.
  const t = heatThresholds([1, 1, 1, 1, 0, 1]);
  assert.deepEqual(t, [1, 1, 1]);
  const legend = heatLegend(t, String);
  assert.deepEqual(legend.map((s) => s.words), ["None", "Up to 1", "More than 1"]);
  assert.deepEqual(legend.map((s) => s.level), [0, 1, 4]);
  // Each step is its own key: no two share a level or words.
  assert.equal(new Set(legend.map((s) => s.level)).size, legend.length);
  assert.equal(new Set(legend.map((s) => s.words)).size, legend.length);
  // Every level drawn has its step in the legend.
  for (const v of [1]) assert.ok(legend.some((s) => s.level === heatLevel(v, t)));
  assert.deepEqual(words([1, 1, 3]), ["None", "Up to 1", "Up to 3", "More than 3"]);
  assert.deepEqual(heatLegend([1, 1, 3], String).map((s) => s.level), [0, 1, 3, 4]);
});
