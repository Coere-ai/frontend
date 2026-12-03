import assert from "node:assert/strict";
import { test } from "node:test";

import { parseMeasures } from "./measures";

const NOW = Date.UTC(2026, 11, 3, 15, 30);
const HOUR = "2026-12-03T15:00:00.000Z";
const zeros = () => new Array(12).fill(0);
const hist = (i: number, n: number) => zeros().map((_, k) => (k === i ? n : 0));
const parse = (measures: unknown) => parseMeasures({ events: [], measures }, NOW);

test("each kind takes its own fields", () => {
  const { measures, dropped } = parse([
    { kind: "chat_save", runs: 1, ms: 420, chars: 9000, hist: hist(2, 1), ai: "chatgpt", hour: HOUR },
    { kind: "extract_all", runs: 1, ms: 60000, chats: 40, failures: 2, hist: hist(4, 1), ai: "claude" },
    { kind: "memory_build", runs: 1, ms: 300000, chats: 120, memories: 400, firstBuilds: 1, ai: "claude" },
    { kind: "context_import", runs: 1, sourceTokens: 12000, injectedTokens: 800, memories: 14, ai: "gemini" },
    { kind: "transfer", runs: 1, tokensMoved: 3000, ai: "grok" },
  ]);
  assert.equal(dropped, 0);
  assert.deepEqual(measures.map((m) => m.kind), ["chat_save", "extract_all", "memory_build", "context_import", "transfer"]);
  assert.equal(measures[2].ai, undefined, "a memory build names no AI");
  assert.equal(measures[0].hour, HOUR);
});

test("a bad entry is dropped alone", () => {
  const good = { kind: "chat_save", runs: 1, ms: 10 };
  const bad: unknown[] = [
    { kind: "chat_saved", runs: 1 },
    { kind: "chat_save", runs: 0 },
    { kind: "chat_save", runs: 10_001 },
    { kind: "chat_save", runs: 1.5 },
    { kind: "chat_save", runs: 1, ms: 600_001 },
    { kind: "chat_save", runs: 2, ms: 1_200_001 },
    { kind: "chat_save", runs: 1, chars: 10_000_001 },
    { kind: "chat_save", runs: 1, hist: zeros().slice(1) },
    { kind: "chat_save", runs: 1, hist: hist(3, 2) },
    { kind: "chat_save", runs: 2, hist: [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { kind: "chat_save", runs: 1, hist: [-1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { kind: "chat_save", runs: 1, tokensMoved: 5 },
    { kind: "chat_save", runs: 1, title: "My chat" },
    { kind: "extract_all", runs: 1, ms: 604_800_001 },
    { kind: "extract_all", runs: 1, chats: 100_001 },
    { kind: "memory_build", runs: 1, firstBuilds: 2 },
    { kind: "memory_build", runs: 1, memories: 1_000_001 },
    { kind: "context_import", runs: 1, memories: 10_001 },
    { kind: "context_import", runs: 1, sourceTokens: 100_000_001 },
    { kind: "context_import", runs: 1, ms: 5 },
    { kind: "transfer", runs: 1, tokensMoved: -1 },
    "chat_save",
    null,
  ];
  const { measures, dropped } = parse([good, ...bad]);
  assert.deepEqual(measures, [{ kind: "chat_save", runs: 1, ms: 10 }]);
  assert.equal(dropped, bad.length);
});

test("past 50 the rest are dropped", () => {
  const list = Array.from({ length: 60 }, (_, i) => ({ kind: "transfer", runs: 1, tokensMoved: i, ai: i % 2 ? "claude" : "chatgpt", hour: new Date(NOW - i * 3_600_000).toISOString() }));
  const { measures, dropped } = parse(list);
  assert.equal(measures.length, 50);
  assert.equal(dropped, 10);
});

test("entries of one kind, AI and hour are summed", () => {
  const { measures } = parse([
    { kind: "chat_save", runs: 1, ms: 100, chars: 10, hist: hist(1, 1), ai: "claude", hour: HOUR },
    { kind: "chat_save", runs: 2, ms: 900, chars: 30, hist: hist(3, 2), ai: "claude", hour: "2026-12-03T15:45:00Z" },
    { kind: "chat_save", runs: 1, ms: 50, ai: "chatgpt", hour: HOUR },
  ]);
  assert.deepEqual(measures[0], { kind: "chat_save", runs: 3, ms: 1000, chars: 40, hist: [0, 1, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0], ai: "claude", hour: HOUR });
  assert.equal(measures.length, 2);
});

test("an unknown AI is other, an hour too old is held to 7 days, a body without measures has none", () => {
  const { measures } = parse([{ kind: "transfer", runs: 1, ai: "newai", hour: "2026-10-01T00:00:00Z" }]);
  assert.deepEqual(measures[0], { kind: "transfer", runs: 1, ai: "other", hour: "2026-11-26T15:00:00.000Z" });
  assert.deepEqual(parseMeasures({ events: [{ kind: "extract_chat", count: 1 }] }, NOW), { measures: [], dropped: 0 });
  assert.deepEqual(parseMeasures({ events: [], measures: "x" }, NOW), { measures: [], dropped: 1 });
});
