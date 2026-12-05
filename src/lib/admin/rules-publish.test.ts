import assert from "node:assert/strict";
import { test } from "node:test";

import { offLines, publishedLines, readPublishedRules, refreshLine, REFRESH_MESSAGE } from "./rules-publish";

const DOC = {
  schema: 1,
  seq: 4,
  issued: "2026-12-05T10:30:00.000Z",
  minVersion: "1.2.0",
  flags: { capture: true, autoCapture: true, import: true, sites: { grok: { capture: false, import: false }, kimi: { capture: true, import: false } } },
  sites: {},
  sig: { kid: "0123456789abcdef", alg: "ES256", value: "AA" },
};

test("reads the served rules: none, unreadable, or seq, time, minimum and switches", () => {
  assert.deepEqual(readPublishedRules(404, ""), { kind: "none" });
  assert.deepEqual(readPublishedRules(503, ""), { kind: "error" });
  assert.deepEqual(readPublishedRules(200, "{nope"), { kind: "error" });
  assert.deepEqual(readPublishedRules(200, JSON.stringify(DOC)), { kind: "ok", seq: 4, issued: DOC.issued, minVersion: "1.2.0", off: ["Grok: capture and import", "Kimi: import"] });
});

test("says what is published in short lines", () => {
  assert.deepEqual(publishedLines({ kind: "none" }), ["Nothing is published yet. Every Coere runs on the rules it was built with."]);
  assert.deepEqual(publishedLines(readPublishedRules(200, JSON.stringify(DOC))), ["Published: seq 4, signed 2026-12-05 10:30 UTC.", "Minimum version: 1.2.0.", "Switched off: Grok: capture and import, Kimi: import."]);
  assert.deepEqual(publishedLines({ kind: "ok", seq: 1, issued: null, minVersion: "0.0.0", off: [] }), ["Published: seq 1.", "No minimum version.", "Every switch is on."]);
  assert.deepEqual(offLines({ capture: false, autoCapture: false, import: false, sites: {} }), ["Capture everywhere", "Saving as you chat everywhere", "Importing everywhere"]);
});

test("reads this browser's Coere's answer to Publish rules", () => {
  assert.deepEqual(REFRESH_MESSAGE, { type: "coere.rules.refresh" });
  assert.match(refreshLine([{ ok: false, reason: "no_answer" }, { ok: true, answer: { ok: true, seq: 4 } }]), /^This browser's Coere now runs on seq 4\./);
  assert.match(refreshLine([{ ok: true, answer: { ok: false, reason: "failed" } }]), /could not take the rules/);
  assert.match(refreshLine([{ ok: false, reason: "missing" }]), /^No Coere in this browser answered\./);
  assert.match(refreshLine([]), /^No Coere in this browser answered\./);
});
