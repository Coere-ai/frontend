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

test("the legend names each step's range", () => {
  assert.deepEqual(heatLegend([2, 4, 6], String), ["None", "Up to 2", "Up to 4", "Up to 6", "More than 6"]);
  assert.deepEqual(heatLegend([], String), ["None"]);
});
