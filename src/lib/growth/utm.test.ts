import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanUtm, readUtm } from "./utm";

test("utm values are lowercased and kept only when well formed", () => {
  const q = new URLSearchParams("utm_source=Newsletter&utm_medium=email&utm_campaign=launch%20week&x=1");
  assert.deepEqual(readUtm((n) => q.get(n)), { source: "newsletter", medium: "email" });
  assert.equal(readUtm(() => null), null);
  assert.equal(readUtm((n) => (n === "utm_source" ? "a".repeat(41) : null)), null);
  assert.deepEqual(readUtm((n) => (n === "utm_campaign" ? "spring_2027.v2-a" : null)), { campaign: "spring_2027.v2-a" });
});

test("a utm object from a body is checked again", () => {
  assert.deepEqual(cleanUtm({ source: "x.com", medium: "<b>", campaign: 5 }), { source: "x.com" });
  assert.equal(cleanUtm("source=x"), null);
  assert.equal(cleanUtm(null), null);
});
