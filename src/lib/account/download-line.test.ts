import assert from "node:assert/strict";
import { test } from "node:test";

import { downloadLine } from "./download-line";

test("a failed download says why, in a plain line", () => {
  assert.equal(downloadLine("data", { status: 401 }), "You were signed out. Reload the page to sign in again.");
  assert.equal(downloadLine("data", { status: 429, retryAfter: "1500" }), "You downloaded this five times this hour. Try again in 25 minutes.");
  assert.equal(downloadLine("data", { status: 429, retryAfter: "40" }), "You downloaded this five times this hour. Try again in 1 minute.");
  assert.equal(downloadLine("memory", { status: 429, retryAfter: null }), "You downloaded this twenty times this hour. Try again later.");
  assert.equal(downloadLine("memory", { status: 404 }), "There is no memory copy on coere.ai.");
  assert.equal(downloadLine("data", { status: 503 }), "coere.ai could not make the file just now. Try again in a minute.");
  assert.equal(downloadLine("data", { status: 500 }), "coere.ai could not make the file just now. Try again in a minute.");
  assert.equal(downloadLine("data", "broken"), "The download stopped before the end. Try again in a minute.");
  assert.equal(downloadLine("memory", "offline"), "Coere cannot reach coere.ai right now. Try again when you are back online.");
});
