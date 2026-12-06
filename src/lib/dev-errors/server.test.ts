import assert from "node:assert/strict";
import { test } from "node:test";

import { groupKey, httpLine, reportedFailure } from "./scrub";
import { createServerRecorder, MINUTE_MAX } from "./server";

test("a failed call is named by method, route and status, and groups by route and status", () => {
  assert.equal(httpLine("post", "/api/v1/cloud/build/12345678?token=abc", 503), "POST /api/v1/cloud/build/:id 503");
  assert.equal(httpLine("POST", "/api/v1/cloud/app/call", 503, "unavailable"), "POST /api/v1/cloud/app/call 503: unavailable");
  assert.notEqual(groupKey("error", "POST /api/v1/cloud/app/call 503", null), groupKey("error", "POST /api/v1/cloud/app/call 500", null));
  assert.notEqual(groupKey("error", "POST /api/v1/cloud/app/call 503", null), groupKey("error", "POST /api/v1/cloud/build 503", null));
  assert.equal(groupKey("error", "GET /api/x 503: took 12 ms", null), groupKey("error", "GET /api/x 503: took 40 ms", null));
  assert.deepEqual([reportedFailure("/api/v1/cloud/build", 503), reportedFailure("/api/x", 429), reportedFailure("/pricing", 500), reportedFailure("/api/dev-errors", 503)], [true, false, false, false]);
});

test("a server error is scrubbed, written with source server and its route, and its repeats fold", () => {
  let t = 0;
  const r = createServerRecorder(() => async () => true, () => t);
  const first = r.take({ route: "/api/v1/cloud/app/call?x=1", message: "cloud front door: apps/cloud threw (Error: no user maya@fernhill.example, key sk-abcdefghijklmnopqrstu)" });
  assert.equal(first?.source, "server");
  assert.equal(first?.page, "/api/v1/cloud/app/call");
  assert.equal(first?.message, "cloud front door: apps/cloud threw (Error: no user <email>, key <key>)");
  assert.equal(first?.repeats, 1);
  assert.match(first!.fingerprint, /^[0-9a-f]{16}$/);
  assert.equal(r.take({ route: "/api/v1/cloud/app/call", message: "cloud front door: apps/cloud threw (Error: no user a@b.example, key sk-zzzzzzzzzzzzzzzzzzzz)" }), null);
  t = 61_000;
  assert.equal(r.take({ route: "/api/v1/cloud/app/call", message: "cloud front door: apps/cloud threw (Error: no user <email>, key <key>)" })?.repeats, 2);
});

test("an instance writes at most MINUTE_MAX rows a minute", () => {
  const r = createServerRecorder(() => async () => true, () => 0);
  const written = Array.from({ length: MINUTE_MAX + 5 }, (_, i) => r.take({ route: `/api/r${"x".repeat(i)}`, message: `GET /api/r${"x".repeat(i)} 500` })).filter(Boolean);
  assert.equal(written.length, MINUTE_MAX);
});
