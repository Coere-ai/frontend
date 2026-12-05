// Seeds the admin Dev page's Builds tab (migration 17, T4 and T13d): three
// weeks of thin v4 memory builds, with their steps and their events by
// class. Maya's first build saved her memory; one first build of 60 chats
// cost $0.55 and saved nothing, every extraction ending at max_tokens with
// output at the cap; others run, wait on a usage limit, failed on overloaded
// answers or were stopped by a Reset memory. Counts and classes only, as
// the real tables hold: never chat or model text.

import { insertRows } from "./insert.mjs";
import { MAYA, random } from "./people.mjs";

const MIN = 60_000;
const HOUR = 60 * MIN;
const SHA = "a3f1c2d4e5b6978899aabbccddeeff00112233445566778899aabbccddeeff00";

/**
 * Each run: whose (an index into the other people, or Maya), when it began
 * (hours ago), how long it ran, and what it did. `events` lists
 * [job kind, stage, class or null, count, status, stop reason, output tokens].
 */
const RUNS = [
  { who: "maya", hoursAgo: 20 * 24, minutes: 26, kind: "first", state: "done", chats: 148, jobs: 160, failed: 3, refused: 0, memories: 214, cost: 620_000, events: [["extract", "label", null, 140, 200, "end_turn", 1800], ["extract", "parse", "validate", 3, 200, "end_turn", 2100], ["sort", "done", null, 17, 200, "end_turn", 300]] },
  { who: 0, hoursAgo: 3, minutes: 18, kind: "first", state: "done", chats: 60, jobs: 64, failed: 64, refused: 0, memories: 0, cost: 550_000, events: [["extract", "label", "max_tokens", 60, 200, "max_tokens", 4096], ["extract", "merge", "empty", 4, 200, "end_turn", 0]] },
  { who: 1, hoursAgo: 0.2, minutes: null, kind: "first", state: "running", chats: 92, jobs: 98, failed: 0, refused: 0, memories: 41, cost: 210_000, events: [["extract", "label", null, 44, 200, "end_turn", 1500]] },
  { who: 2, hoursAgo: 5, minutes: null, kind: "update", state: "waiting", wait: "usage_limit", chats: 12, jobs: 14, failed: 0, refused: 0, memories: 6, cost: 40_000, events: [["extract", "label", null, 8, 200, "end_turn", 1200], ["extract", "label", "limit", 2, 429, null, null]] },
  { who: 3, hoursAgo: 30, minutes: 9, kind: "first", state: "failed", stop: "overloaded", chats: 35, jobs: 38, failed: 21, refused: 0, memories: 0, cost: 90_000, events: [["extract", "label", "http", 21, 529, null, null], ["extract", "label", null, 9, 200, "end_turn", 1600]] },
  { who: 4, hoursAgo: 2 * 24, minutes: 4, kind: "update", state: "done", chats: 8, jobs: 9, failed: 0, refused: 0, memories: 11, cost: 30_000, events: [["extract", "label", null, 9, 200, "end_turn", 1100]] },
  { who: 5, hoursAgo: 4 * 24, minutes: 14, kind: "first", state: "stopped", stop: "memory_reset", chats: 51, jobs: 55, failed: 2, refused: 1, memories: 19, cost: 140_000, events: [["extract", "label", null, 30, 200, "end_turn", 1700], ["extract", "label", "refused", 1, 200, "refusal", 40], ["extract", "parse", "parse", 2, 200, "end_turn", 2600]] },
  { who: 6, hoursAgo: 6 * 24, minutes: 21, kind: "first", state: "done", chats: 120, jobs: 131, failed: 5, refused: 0, memories: 176, cost: 480_000, events: [["extract", "label", null, 126, 200, "end_turn", 1900], ["extract", "label", "max_tokens", 5, 200, "max_tokens", 4096]] },
  { who: "maya", hoursAgo: 9 * 24, minutes: 3, kind: "update", state: "done", chats: 6, jobs: 7, failed: 0, refused: 0, memories: 9, cost: 20_000, events: [["extract", "label", null, 7, 200, "end_turn", 900]] },
  { who: 7, hoursAgo: 12 * 24, minutes: 7, kind: "update", state: "done", chats: 14, jobs: 15, failed: 0, refused: 0, memories: 0, cost: 0, events: [["extract", "label", "stale", 15, null, null, null]] },
  { who: 8, hoursAgo: 15 * 24, minutes: 33, kind: "first", state: "done", chats: 210, jobs: 228, failed: 9, refused: 0, memories: 302, cost: 910_000, events: [["extract", "label", null, 219, 200, "end_turn", 2000], ["extract", "parse", "validate", 9, 200, "end_turn", 2300]] },
  { who: 9, hoursAgo: 18 * 24, minutes: 12, kind: "first", state: "done", chats: 40, jobs: 44, failed: 44, refused: 0, memories: 0, cost: 310_000, events: [["extract", "parse", "validate", 44, 200, "end_turn", 2800]] },
];

export async function seedBuilds(db, people, now) {
  const r = random(0xb0d);
  const maya = people.find((p) => p.email === MAYA.email);
  const others = people.filter((p) => p.email !== MAYA.email && p.username).slice(20, 40);
  const runs = [];
  const steps = [];
  const events = [];
  RUNS.forEach((x, i) => {
    const who = x.who === "maya" ? maya : others[x.who];
    const id = `00000000-0000-4000-9000-${String(i + 1).padStart(12, "0")}`;
    const start = now - x.hoursAgo * HOUR;
    const end = x.minutes === null ? null : start + x.minutes * MIN;
    runs.push({
      id,
      user_id: who.id,
      kind: x.kind,
      state: x.state,
      wait_reason: x.wait ?? null,
      chats: x.chats,
      jobs_planned: x.jobs,
      jobs_done: x.jobs - x.failed,
      jobs_failed: x.failed,
      jobs_refused: x.refused,
      memories_added: x.memories,
      cost_micros: x.cost,
      stop_class: x.stop ?? null,
      started_at: new Date(start).toISOString(),
      ended_at: end === null ? null : new Date(end).toISOString(),
      finish_seen_at: end === null ? null : new Date(end + 5 * MIN).toISOString(),
      idempotency_key: `seed-build-${String(i + 1).padStart(8, "0")}`,
      updated_at: new Date(end ?? now - 2 * MIN).toISOString(),
    });
    // Steps of at most four and a half minutes each, the cost spread over them.
    const span = (end ?? now) - start;
    const count = Math.max(1, Math.ceil(span / (4.5 * MIN)));
    for (let s = 0; s < count; s++) {
      const from = start + s * 4.5 * MIN;
      const last = s === count - 1;
      const to = last ? end : from + 4.5 * MIN;
      steps.push({
        run_id: id,
        user_id: who.id,
        seq: s + 1,
        started_at: new Date(from).toISOString(),
        ended_at: to === null ? null : new Date(to).toISOString(),
        jobs_done: Math.round((x.jobs - x.failed) / count),
        jobs_failed: Math.round(x.failed / count),
        calls: Math.round(x.jobs / count) + r.int(0, 3),
        cost_micros: Math.round(x.cost / count),
        end_reason: to === null ? null : last ? (x.state === "failed" ? "failed" : x.state === "stopped" ? "lost_lease" : x.state === "waiting" ? "usage_limit" : "done") : "deadline",
      });
    }
    for (const [jobKind, stage, cls, n, status, stop, tokens] of x.events) {
      for (let k = 0; k < n; k++) {
        events.push({
          run_id: id,
          user_id: who.id,
          at: new Date(start + Math.floor(r.next() * Math.max(MIN, span))).toISOString(),
          job_kind: jobKind,
          stage,
          class: cls,
          status,
          stop_reason: stop,
          output_tokens: tokens === null ? null : cls === "max_tokens" ? tokens : Math.max(0, tokens - r.int(0, 400)),
          prompt_sha: SHA,
          request_id: `req_seed_${i}_${k}`,
        });
      }
    }
  });
  await insertRows(db, "public.build_runs", runs);
  await insertRows(db, "public.build_steps", steps);
  await insertRows(db, "public.build_events", events);
}
