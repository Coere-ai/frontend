import assert from "node:assert/strict";
import { test } from "node:test";

import {
  aiName,
  byAi,
  byDirection,
  changeParts,
  changeText,
  decodeCursor,
  encodeCursor,
  isMissing,
  nextCursor,
  rangeDates,
  readQuery,
  readRange,
  readSort,
  readWindow,
  readZone,
  sevenDayAverage,
  toActivityDays,
  toActivityTotals,
  toBreakdown,
  toPeak,
  toPersonActivity,
  yearDates,
  yearGrid,
} from "./activity";

const NOW = Date.parse("2026-11-26T15:30:00Z"); // a Thursday
const ID = "0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f";

test("a range is whole UTC days ending today, with the same length just before it", () => {
  assert.deepEqual(rangeDates("7d", NOW), { key: "7d", days: 7, from: "2026-11-20", to: "2026-11-26", beforeFrom: "2026-11-13", beforeTo: "2026-11-19" });
  const year = rangeDates("12m", NOW);
  assert.equal(year.from, "2025-11-27");
  assert.equal(year.beforeTo, "2025-11-26");
  assert.equal(year.beforeFrom, "2024-11-27");
  assert.equal(readRange("90d"), "90d");
  assert.equal(readRange("400d"), "30d");
  assert.equal(readRange(null), "30d");
  assert.deepEqual(yearDates(NOW), { from: "2025-11-21", to: "2026-11-26" });
});

test("the totals row becomes the tiles, bigints that arrive as strings included", () => {
  const t = toActivityTotals({ accounts: "100000", sharing: 95000, active_today: 12, active_7d: "40", active_30d: 90, sign_ups: 3, chats_saved: "5", memory_sent: 2, tokens_sent: "900", tokens_saved: 1, ai_requests: 7, ai_tokens: 70, ai_cost_micros: "1500" });
  assert.deepEqual(t, { accounts: 100000, sharing: 95000, activeToday: 12, active7d: 40, active30d: 90, signUps: 3, chatsSaved: 5, memorySent: 2, tokensSent: 900, tokensSaved: 1, aiRequests: 7, aiTokens: 70, aiCostMicros: 1500 });
  assert.equal(toActivityTotals(null).accounts, 0);
});

test("days come back oldest first, and a person's rows read zero for active and sign ups", () => {
  const days = toActivityDays([
    { day: "2026-11-02", chats_saved: 3, tokens_sent: "10" },
    { day: "2026-11-01T00:00:00Z", chats_saved: 1, active_accounts: 4, ai_cost_micros: 9 },
  ]);
  assert.deepEqual(days.map((d) => d.date), ["2026-11-01", "2026-11-02"]);
  assert.equal(days[0]?.activeAccounts, 4);
  assert.equal(days[1]?.activeAccounts, 0);
  assert.equal(days[1]?.tokensSent, 10);
});

test("the peak grid always has 168 cells, Sunday midnight first, empty ones zero", () => {
  const cells = toPeak([
    { dow: 1, hour: 9, hours: 4, chats_saved: 8, ai_requests: "12" },
    { dow: "6", hour: "23", hours: 5, uses: 2 },
  ]);
  assert.equal(cells.length, 168);
  assert.deepEqual([cells[0]?.dow, cells[0]?.hour], [0, 0]);
  const monday9 = cells[24 + 9]!;
  assert.deepEqual([monday9.hours, monday9.chatsSaved, monday9.aiRequests], [4, 8, 12]);
  assert.equal(cells[167]?.uses, 2);
  assert.equal(cells[5]?.chatsSaved, 0);
});

const breakdown = toBreakdown([
  { direction: "in", kind: "extract_chat", ai: "claude", uses: 30, tokens_sent: 0, tokens_saved: 0 },
  { direction: "in", kind: "extract_chat", ai: "chatgpt", uses: "50", tokens_sent: 0, tokens_saved: 0 },
  { direction: "out", kind: "context_import", ai: "claude", uses: 10, tokens_sent: "4000", tokens_saved: 900 },
  { direction: "out", kind: "transfer", ai: "claude", uses: 2, tokens_sent: 600, tokens_saved: 0 },
  { direction: "out", kind: "transfer", ai: "something_new", uses: 1, tokens_sent: 5, tokens_saved: 0 },
  { direction: "", kind: "memory_search", ai: "", uses: 70, tokens_sent: 0, tokens_saved: 0 },
  { direction: "", kind: "cori_chat", ai: "", uses: 9, tokens_sent: 0, tokens_saved: 0 },
  { direction: "sideways", kind: "voice", ai: "", uses: 0, tokens_sent: 0, tokens_saved: 0 },
]);

test("by AI: saved and sent per AI, most used first, unknown AIs as another AI", () => {
  assert.deepEqual(byAi(breakdown), [
    { ai: "chatgpt", name: "ChatGPT", saved: 50, sent: 0, tokensSent: 0 },
    { ai: "claude", name: "Claude", saved: 30, sent: 12, tokensSent: 4600 },
    { ai: "other", name: "Another AI", saved: 0, sent: 1, tokensSent: 5 },
  ]);
  assert.equal(aiName("meta_ai"), "Meta AI");
  assert.equal(aiName("x"), "Another AI");
});

test("by direction: saved into Coere against sent into a chat, the rest by kind", () => {
  assert.deepEqual(byDirection(breakdown), {
    saved: 80,
    sent: 13,
    tokensSent: 4605,
    other: [
      { kind: "memory_search", uses: 70 },
      { kind: "cori_chat", uses: 9 },
    ],
  });
});

test("the 7 day average averages what there is at the start", () => {
  assert.deepEqual(sevenDayAverage([7, 7, 7, 7, 7, 7, 7, 14]), [7, 7, 7, 7, 7, 7, 7, 8]);
  assert.deepEqual(sevenDayAverage([2, 4]), [2, 3]);
  assert.deepEqual(sevenDayAverage([]), []);
});

test("the change on the range before reads as words", () => {
  assert.equal(changeText(112, 100, "30 days"), "Up 12% on the 30 days before");
  assert.equal(changeText(97, 100, "7 days"), "Down 3% on the 7 days before");
  assert.equal(changeText(100, 100, "7 days"), "Same as the 7 days before");
  assert.equal(changeText(5, 0, "90 days"), "None in the 90 days before");
  assert.equal(changeText(0, 0, "90 days"), "None in this or the 90 days before");
});

test("the year grid is 53 weeks from Sunday, the latest week last, future and missing days empty", () => {
  const days = [];
  for (let t = Date.parse("2025-11-21T00:00:00Z"); t <= Date.parse("2026-11-26T00:00:00Z"); t += 86_400_000) days.push({ date: new Date(t).toISOString().slice(0, 10), value: 1 });
  const g = yearGrid(days.filter((d) => d.date !== "2026-07-04"), "2026-11-26");
  assert.equal(g.weeks.length, 53);
  assert.ok(g.weeks.every((w) => w.length === 7));
  const last = g.weeks[52]!;
  // 2026-11-22 is a Sunday; Thursday the 26th is today, Friday and Saturday are to come.
  assert.equal(last[0]?.date, "2026-11-22");
  assert.equal(last[4]?.date, "2026-11-26");
  assert.equal(last[5], null);
  assert.equal(last[6], null);
  // The first column is the Sunday 52 weeks before.
  assert.equal(g.weeks[0]![0]?.date, "2025-11-23");
  // Two days to come and the one with no row.
  assert.equal(g.weeks.flat().filter((c) => c === null).length, 3);
  // A day before the data starts is empty too.
  assert.equal(yearGrid([{ date: "2026-11-26", value: 4 }], "2026-11-26").weeks.flat().filter(Boolean).length, 1);
  // One label per month, each over the week whose Sunday is in its first seven days.
  assert.deepEqual(g.months.map((m) => m.label), ["Dec", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov"]);
  assert.equal(g.weeks[g.months[0]!.week]![0]?.date, "2025-12-07");
});

test("a time zone is UTC or a name the platform knows, nothing else", () => {
  assert.equal(readZone("Europe/Berlin"), "Europe/Berlin");
  assert.equal(readZone("UTC"), "UTC");
  assert.equal(readZone("Etc/UTC"), "UTC");
  assert.equal(readZone("Mars/Base"), "UTC");
  assert.equal(readZone("Europe/Berlin'; drop table x"), "UTC");
  assert.equal(readZone(null), "UTC");
});

test("a missing reader or column means the migration has not run, nothing else does", () => {
  for (const code of ["PGRST202", "42883", "42703", "42P01"]) assert.equal(isMissing({ code }), true);
  assert.equal(isMissing({ code: "57014" }), false);
  assert.equal(isMissing(null), false);
});

test("the people list reads only its own sorts, windows and a short query", () => {
  assert.equal(readSort("spend"), "spend");
  assert.equal(readSort("email"), "joined");
  assert.equal(readWindow("30d"), "30d");
  assert.equal(readWindow("7d"), "all");
  assert.equal(readQuery("  Maya "), "Maya");
  assert.equal(readQuery("x".repeat(90)).length, 64);
});

test("a cursor round trips for its own sort and is refused for another", () => {
  const row = { id: ID, createdAt: "2026-11-01T10:00:00.000Z", lastSeenAt: null, chatsSaved: 12, tokensSent: 900, periodCostMicros: 70 };
  for (const sort of ["chats", "tokens", "spend", "joined", "last_active"] as const) {
    const c = nextCursor(row, sort);
    assert.deepEqual(decodeCursor(encodeCursor(c), sort), c);
  }
  assert.deepEqual(nextCursor(row, "tokens"), { num: 900, id: ID });
  assert.deepEqual(nextCursor(row, "last_active"), { at: null, id: ID });
  assert.equal(decodeCursor(encodeCursor({ num: 4, id: ID }), "joined"), null);
  assert.equal(decodeCursor(encodeCursor({ at: null, id: ID }), "joined"), null);
  assert.equal(decodeCursor(encodeCursor({ num: 4, id: "../x" }), "chats"), null);
  assert.equal(decodeCursor(encodeCursor({ num: -1, id: ID }), "chats"), null);
  assert.equal(decodeCursor("not a cursor", "chats"), null);
  assert.equal(decodeCursor(null, "chats"), null);
});

test("a people row keeps the numbers and the display name, never an email", () => {
  const p = toPersonActivity({ user_id: ID, username: "maya_collins", display_name: "Maya Collins", share_usage: false, chats_saved: "3", memory_sent: 1, tokens_sent: 50, ai_tokens: 9, cost_micros: "70", email: "x@users.coere.ai" });
  assert.deepEqual(p, { id: ID, displayName: "Maya Collins", shareUsage: false, chatsSaved: 3, memorySent: 1, tokensSent: 50, aiTokens: 9, periodCostMicros: 70 });
});

test("a stat card's change splits into its figure and its period", () => {
  assert.deepEqual(changeParts(112, 100, "30 days"), { change: "+12%", against: "vs prior 30 days", tone: "up" });
  assert.deepEqual(changeParts(97, 100, "7 days"), { change: "−3%", against: "vs prior 7 days", tone: "down" });
  assert.deepEqual(changeParts(100, 100, "7 days"), { change: "0%", against: "vs prior 7 days", tone: "flat" });
  assert.deepEqual(changeParts(5, 0, "7 days"), { against: "None in the 7 days before", tone: "flat" });
  assert.deepEqual(changeParts(0, 0, "7 days"), { against: "None in this or the 7 days before", tone: "flat" });
});
