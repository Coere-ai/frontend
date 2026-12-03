import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DAY_COUNT_PER_KIND, DAY_SAVED, DAY_SENT, dailyCapArgs, mergeByKind, parseEvents, perRequestCount, SAVED_PER_USE, storeEvents } from "./events";

describe("parseEvents", () => {
  it("accepts counts and tokens saved on imports and transfers", () => {
    const events = [
      { kind: "context_import", count: 2, tokensSaved: 18000 },
      { kind: "transfer", count: 1, tokensSaved: 0 },
      { kind: "memory_search", count: 40 },
    ];
    assert.deepEqual(parseEvents({ events }), events);
  });

  it("refuses an unknown kind, a bad count, tokens saved elsewhere, or a big batch", () => {
    assert.equal(parseEvents({ events: [{ kind: "chat_text", count: 1 }] }), null);
    assert.equal(parseEvents({ events: [{ kind: "voice", count: 0 }] }), null);
    assert.equal(parseEvents({ events: [{ kind: "voice", count: 1.5 }] }), null);
    assert.equal(parseEvents({ events: [{ kind: "voice", count: 100_001 }] }), null);
    assert.equal(parseEvents({ events: [{ kind: "voice", count: 1, tokensSaved: 5 }] }), null);
    assert.equal(parseEvents({ events: [{ kind: "transfer", count: 1, tokensSaved: -1 }] }), null);
    assert.equal(parseEvents({ events: [{ kind: "transfer", count: 1, tokensSaved: 100_000_001 }] }), null);
    assert.equal(parseEvents({ events: Array.from({ length: 51 }, () => ({ kind: "voice", count: 1 })) }), null);
    assert.equal(parseEvents({ events: [] }), null);
    assert.equal(parseEvents({ events: [], measures: [] }), null);
    assert.equal(parseEvents({}), null);
  });

  it("takes an empty events list when measures ride beside it", () => {
    assert.deepEqual(parseEvents({ events: [], measures: [{ kind: "transfer", runs: 1 }] }), []);
  });
});

describe("the caps on one batch", () => {
  it("keeps a real batch from the extension as it is", () => {
    // About what ten minutes of a busy build sends (coere-v2 usage-tally.ts).
    const events = [
      { kind: "extract_chat", count: 600 },
      { kind: "context_import", count: 3, tokensSaved: 41_000 },
      { kind: "memory_search", count: 25 },
      { kind: "memory_built", count: 1 },
    ];
    assert.deepEqual(parseEvents({ events }), events);
  });

  it("clamps a kind's summed count, so one request cannot add 5e6 imports", () => {
    const events = Array.from({ length: 50 }, () => ({ kind: "context_import", count: 100_000, tokensSaved: 100_000_000 }));
    const out = parseEvents({ events });
    assert.ok(out);
    assert.equal(out.length, 1);
    assert.equal(out[0].count, perRequestCount("context_import"));
    assert.ok(out[0].count <= 1_000);
    // One stored row may hold at most 100,000,000 tokens saved (app_events_saved_sane).
    assert.equal(out[0].tokensSaved, 100_000_000);
  });

  it("clamps tokens saved to what that many imports can save", () => {
    const out = parseEvents({ events: [{ kind: "context_import", count: 1, tokensSaved: 100_000_000 }] });
    assert.deepEqual(out, [{ kind: "context_import", count: 1, tokensSaved: SAVED_PER_USE }]);
    assert.ok(SAVED_PER_USE <= 1_000_000);
  });

  it("gives a whole backfill of chats more room than the other kinds", () => {
    assert.ok(perRequestCount("extract_chat") >= 5_000);
    assert.equal(parseEvents({ events: [{ kind: "extract_chat", count: 100_000 }] })?.[0].count, perRequestCount("extract_chat"));
  });

  it("sends record_app_events_capped the day's bounds for the account", () => {
    assert.deepEqual(dailyCapArgs("u1", "d1", [{ kind: "voice", count: 1 }]), {
      p_user: "u1",
      p_device: "d1",
      p_events: [{ kind: "voice", count: 1 }],
      p_day_count: DAY_COUNT_PER_KIND,
      p_day_saved: DAY_SAVED,
      p_day_sent: DAY_SENT,
    });
    assert.ok(DAY_COUNT_PER_KIND <= 20_000 && DAY_SAVED <= 200_000_000);
  });
});

describe("the AI, the hour and the tokens sent", () => {
  const now = Date.parse("2026-11-26T15:42:10.000Z");

  it("keeps the AI, floors the hour to UTC and keeps tokens sent on imports and transfers", () => {
    const out = parseEvents(
      {
        events: [
          { kind: "extract_chat", count: 3, ai: "claude", hour: "2026-11-26T14:59:59.999Z" },
          { kind: "transfer", count: 1, tokensSaved: 0, tokensSent: 4200, ai: "gemini", hour: "2026-11-26T15:00:00.000Z" },
          { kind: "context_import", count: 2, tokensSaved: 900, tokensSent: 1500, ai: "chatgpt" },
        ],
      },
      now,
    );
    assert.deepEqual(out, [
      { kind: "extract_chat", count: 3, ai: "claude", hour: "2026-11-26T14:00:00.000Z" },
      { kind: "transfer", count: 1, tokensSaved: 0, ai: "gemini", hour: "2026-11-26T15:00:00.000Z", tokensSent: 4200 },
      { kind: "context_import", count: 2, tokensSaved: 900, ai: "chatgpt", tokensSent: 1500 },
    ]);
  });

  it("stores an AI it does not know as other, and never refuses for it", () => {
    const out = parseEvents({ events: [{ kind: "extract_chat", count: 1, ai: "mistral" }, { kind: "extract_chat", count: 2, ai: 7 }] }, now);
    assert.deepEqual(out, [{ kind: "extract_chat", count: 3, ai: "other" }]);
    assert.deepEqual(parseEvents({ events: [{ kind: "voice", count: 1, ai: "" }] }, now), [{ kind: "voice", count: 1 }]);
  });

  it("holds the hour to the last 7 days and to now, and drops one that does not parse", () => {
    const out = parseEvents(
      {
        events: [
          { kind: "voice", count: 1, hour: "2026-11-01T10:00:00.000Z" },
          { kind: "rewrite", count: 1, hour: "2027-01-01T00:00:00.000Z" },
          { kind: "action_run", count: 1, hour: "a while ago" },
        ],
      },
      now,
    );
    assert.deepEqual(out, [
      { kind: "voice", count: 1, hour: "2026-11-19T15:00:00.000Z" },
      { kind: "rewrite", count: 1, hour: "2026-11-26T15:00:00.000Z" },
      { kind: "action_run", count: 1 },
    ]);
  });

  it("refuses tokens sent on any other kind, or out of bounds", () => {
    assert.equal(parseEvents({ events: [{ kind: "extract_chat", count: 1, tokensSent: 5 }] }, now), null);
    assert.equal(parseEvents({ events: [{ kind: "transfer", count: 1, tokensSent: -1 }] }, now), null);
    assert.equal(parseEvents({ events: [{ kind: "transfer", count: 1, tokensSent: 100_000_001 }] }, now), null);
    assert.equal(parseEvents({ events: [{ kind: "transfer", count: 1, tokensSent: 2.5 }] }, now), null);
  });

  it("merges entries by kind, AI and hour, and holds a kind's count to its cap across them", () => {
    const events = [
      ...["claude", "chatgpt", "gemini"].map((ai) => ({ kind: "context_import", count: 600, ai, tokensSent: 100_000_000 })),
      { kind: "context_import", count: 1, ai: "claude" },
    ];
    const out = parseEvents({ events }, now);
    assert.ok(out);
    assert.deepEqual(
      out.map((e) => [e.ai, e.count, e.tokensSent]),
      [["claude", 601, 100_000_000], ["chatgpt", 399, 100_000_000]],
    );
    assert.equal(out.reduce((n, e) => n + e.count, 0), perRequestCount("context_import"));
    // Tokens sent are clamped to what that many uses can carry.
    assert.deepEqual(parseEvents({ events: [{ kind: "transfer", count: 1, tokensSent: 5_000_000 }] }, now), [{ kind: "transfer", count: 1, tokensSent: SAVED_PER_USE }]);
  });

  it("sends the six argument function the day's bound on tokens sent", () => {
    assert.equal(dailyCapArgs("u1", "d1", []).p_day_sent, DAY_SENT);
    assert.ok(DAY_SENT <= 200_000_000);
  });
});

describe("before the activity migration", () => {
  const now = Date.parse("2026-11-26T15:42:10.000Z");

  it("merges by kind exactly as before, dropping the AI, the hour and the tokens sent", () => {
    const events = parseEvents(
      {
        events: [
          { kind: "extract_chat", count: 4, ai: "claude", hour: "2026-11-26T14:00:00.000Z" },
          { kind: "extract_chat", count: 5, ai: "chatgpt" },
          { kind: "context_import", count: 1, tokensSaved: 700, tokensSent: 300, ai: "claude" },
          { kind: "context_import", count: 1, tokensSaved: 800, ai: "gemini" },
        ],
      },
      now,
    );
    assert.ok(events);
    assert.deepEqual(mergeByKind(events), [
      { kind: "extract_chat", count: 9 },
      { kind: "context_import", count: 2, tokensSaved: 1500 },
    ]);
  });

  function fakeDb(missing: ReadonlySet<string>) {
    const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    return {
      calls,
      rpc(fn: string, args: Record<string, unknown>) {
        calls.push({ fn, args });
        const name = `${fn}/${Object.keys(args).length}`;
        return Promise.resolve({ error: missing.has(name) ? { code: "PGRST202" } : null });
      },
    };
  }
  const batch = [
    { kind: "extract_chat" as const, count: 4, ai: "claude" as const },
    { kind: "extract_chat" as const, count: 5, ai: "chatgpt" as const },
  ];

  it("sends every entry to the six argument function once it is there", async () => {
    const db = fakeDb(new Set());
    assert.equal(await storeEvents(db, "u1", "d1", batch), null);
    assert.equal(db.calls.length, 1);
    assert.deepEqual(db.calls[0].args.p_events, batch);
  });

  it("falls back to the five argument function with the batch merged by kind", async () => {
    const db = fakeDb(new Set(["record_app_events_capped/6"]));
    assert.equal(await storeEvents(db, "u1", "d1", batch), null);
    assert.deepEqual(db.calls.map((c) => c.fn), ["record_app_events_capped", "record_app_events_capped"]);
    assert.deepEqual(db.calls[1].args, { p_user: "u1", p_device: "d1", p_events: [{ kind: "extract_chat", count: 9 }], p_day_count: DAY_COUNT_PER_KIND, p_day_saved: DAY_SAVED });
  });

  it("and before 20261125000000_proxy_settle, to record_app_events, still merged", async () => {
    const db = fakeDb(new Set(["record_app_events_capped/6", "record_app_events_capped/5"]));
    assert.equal(await storeEvents(db, "u1", "d1", batch), null);
    assert.deepEqual(db.calls[2], { fn: "record_app_events", args: { p_user: "u1", p_device: "d1", p_events: [{ kind: "extract_chat", count: 9 }] } });
  });

  it("treats Postgres's own missing function code the same way", async () => {
    let n = 0;
    const db = { rpc: () => Promise.resolve({ error: n++ === 0 ? { code: "42883" } : null }) };
    assert.equal(await storeEvents(db, "u1", "d1", batch), null);
    assert.equal(n, 2);
  });

  it("passes any other failure back without a second call", async () => {
    let n = 0;
    const db = { rpc: () => (n++, Promise.resolve({ error: { code: "57014" } })) };
    assert.deepEqual(await storeEvents(db, "u1", "d1", batch), { code: "57014" });
    assert.equal(n, 1);
  });
});
