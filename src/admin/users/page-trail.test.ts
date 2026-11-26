import assert from "node:assert/strict";
import { test } from "node:test";

import { backTrail, nextTrail } from "./page-trail";

test("Next adds the page's cursor once its answer is on screen", () => {
  assert.deepEqual(nextTrail([null], "c1", true), [null, "c1"]);
  assert.deepEqual(nextTrail([null, "c1"], "c2", true), [null, "c1", "c2"]);
});

test("a second Next before the new page arrives adds nothing", () => {
  // Page 1 is still on screen after the first click, with its own next cursor.
  const once = nextTrail([null], "c1", true);
  assert.deepEqual(nextTrail(once, "c1", false), [null, "c1"]);
  // Even if the answer reads as current, the same cursor is never added twice.
  assert.deepEqual(nextTrail(once, "c1", true), [null, "c1"]);
});

test("Next on the last page, or on an answer for another sort, adds nothing", () => {
  assert.deepEqual(nextTrail([null, "c1"], null, true), [null, "c1"]);
  assert.deepEqual(nextTrail([null], "old-sort-cursor", false), [null]);
});

test("Back drops the last page and never the first", () => {
  assert.deepEqual(backTrail([null, "c1", "c2"]), [null, "c1"]);
  assert.deepEqual(backTrail([null]), [null]);
});
