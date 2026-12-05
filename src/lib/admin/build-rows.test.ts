import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  buildDays,
  costlyEmpty,
  failureClasses,
  failureLine,
  filterRuns,
  isRunId,
  runText,
  runTone,
  stateLine,
  stepTime,
  toBuildRun,
  toBuildRunDetail,
  toBuildSummary,
  type BuildRun,
} from "./build-rows";

const RUN = "0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f";
const MAYA = "00000000-0000-4000-8000-0000000000a1";

const row = (o: Record<string, unknown> = {}) => ({
  id: RUN,
  user_id: MAYA,
  username: "maya",
  kind: "first",
  state: "done",
  wait_reason: null,
  stop_class: null,
  chats: 60,
  jobs_planned: 64,
  jobs_done: 60,
  jobs_failed: 4,
  jobs_refused: 0,
  memories_added: 0,
  cost_micros: "550000",
  steps: 3,
  classes: { max_tokens: 41, validate: 3, ok: 12, nonsense: 9 },
  started_at: "2026-12-05T10:00:00+00:00",
  ended_at: "2026-12-05T10:12:00+00:00",
  updated_at: "2026-12-05T10:12:00+00:00",
  ...o,
});

const run = (o: Record<string, unknown> = {}): BuildRun => toBuildRun(row(o))!;

describe("a run line", () => {
  test("reads admin_build_runs' row, keeping only known classes and states", () => {
    const r = run();
    assert.equal(r.costMicros, 550_000);
    assert.deepEqual(r.classes, { max_tokens: 41, validate: 3, ok: 12 });
    assert.equal(toBuildRun(row({ state: "exploded" })), null);
    assert.equal(toBuildRun(row({ id: "not-a-run" })), null);
    assert.equal(toBuildRun(null), null);
    assert.equal(run({ stop_class: "Free text, never shown" }).stopClass, null, "a reason that is not one short word is dropped");
  });

  test("flags a run that cost money and saved no memory once it ended", () => {
    assert.equal(costlyEmpty(run()), true);
    assert.equal(runTone(run()), "negative");
    assert.equal(costlyEmpty(run({ state: "running" })), false, "a running run may still save");
    assert.equal(runTone(run({ state: "running" })), "active");
    assert.equal(costlyEmpty(run({ memories_added: 3 })), false);
    assert.equal(costlyEmpty(run({ cost_micros: 0 })), false);
    assert.equal(runTone(run({ memories_added: 3 })), "positive");
    assert.equal(runTone(run({ state: "waiting", memories_added: 3 })), "warning");
    assert.equal(runTone(run({ state: "failed", memories_added: 3 })), "negative");
    assert.equal(runTone(run({ state: "stopped", memories_added: 3 })), "quiet");
  });

  test("names failure classes most first, without the jobs that went through", () => {
    assert.deepEqual(failureClasses(run().classes), [
      { cls: "max_tokens", n: 41 },
      { cls: "validate", n: 3 },
    ]);
    assert.equal(failureLine(run().classes), "max_tokens 41 +1");
    assert.equal(failureLine({ ok: 4 }), "");
  });

  test("says why a run waits or stopped", () => {
    assert.equal(stateLine(run({ state: "waiting", wait_reason: "usage_limit" })), "Waiting, usage limit");
    assert.equal(stateLine(run({ state: "stopped", stop_class: "memory_reset" })), "Stopped, memory reset");
    assert.equal(stateLine(run()), "Done");
  });

  test("filters by saved nothing, active, failed and one account", () => {
    const runs = [run(), run({ id: "1b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f", state: "running" }), run({ id: "2b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f", state: "failed", user_id: "other", memories_added: 2 })];
    assert.equal(filterRuns(runs, "all", null).length, 3);
    assert.deepEqual(filterRuns(runs, "empty", null).map((r) => r.state), ["done"]);
    assert.deepEqual(filterRuns(runs, "active", null).map((r) => r.state), ["running"]);
    assert.deepEqual(filterRuns(runs, "failed", null).map((r) => r.state), ["failed"]);
    assert.equal(filterRuns(runs, "all", MAYA).length, 2);
  });
});

describe("a run's details", () => {
  const detail = toBuildRunDetail({
    steps: [{ seq: 1, startedAt: "2026-12-05T10:00:00Z", endedAt: "2026-12-05T10:04:30Z", jobsDone: 30, jobsFailed: 2, calls: 40, costMicros: 300000, endReason: "deadline" }],
    events: [
      { jobKind: "extract", stage: "label", class: "max_tokens", stopReason: "max_tokens", n: 41, statuses: [200, "x", 4000], maxOutputTokens: 4096, avgOutputTokens: 4090, firstAt: "a", lastAt: "b", text: "never read" },
      { jobKind: "Not a word!", stage: "parse", class: "weird", n: 2, statuses: [] },
    ],
  });

  test("reads only the fixed fields, never anything else a row might carry", () => {
    assert.deepEqual(detail.events[0], { jobKind: "extract", stage: "label", class: "max_tokens", stopReason: "max_tokens", n: 41, statuses: [200], maxOutputTokens: 4096, avgOutputTokens: 4090, firstAt: "a", lastAt: "b" });
    assert.equal(detail.events[1]!.jobKind, "unknown");
    assert.equal(detail.events[1]!.class, "ok");
    assert.equal(stepTime(detail.steps[0]!), "4 min 30 s");
    assert.equal(stepTime({ startedAt: "2026-12-05T10:00:00Z", endedAt: null }), "running");
    assert.deepEqual(toBuildRunDetail(null), { needsMigration: false, steps: [], events: [] });
  });

  test("copies as plain text of ids, counts, states and classes", () => {
    const text = runText(run(), detail);
    assert.match(text, /^Run 0b6f7c1e/);
    assert.match(text, /Cost money and saved no memory/);
    assert.match(text, /Failures: max_tokens 41, validate 3/);
    assert.match(text, /41 x extract label max_tokens stop max_tokens status 200, output tokens max 4096 avg 4090/);
    assert.doesNotMatch(text, /never read/);
    assert.doesNotMatch(text, /[—–]/);
  });
});

test("the summary, the range and the run id", () => {
  assert.deepEqual(toBuildSummary([{ runs: 4, active: 1, cost_micros: "1100000", memories: 31, costly_empty: 1, failed: 0 }]), { runs: 4, active: 1, costMicros: 1_100_000, memories: 31, costlyEmpty: 1, failed: 0 });
  assert.deepEqual(toBuildSummary(null), { runs: 0, active: 0, costMicros: 0, memories: 0, costlyEmpty: 0, failed: 0 });
  assert.equal(buildDays("7"), 7);
  assert.equal(buildDays("365"), 30);
  assert.equal(buildDays(null), 30);
  assert.equal(isRunId(RUN), true);
  assert.equal(isRunId("../x"), false);
});
