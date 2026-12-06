import assert from "node:assert/strict";
import { test } from "node:test";

import { growthDates, readCohortWeeks, readGrowthRange } from "./growth-range";
import { byUtmSource, toAiBreakdown, toFunnel, toGrowthSummary, toTimings } from "./growth-rows";
import { planLength, readCeilingDollars, readInviteInput, toInviteRows } from "./invite-rows";
import { toCohorts, toRetentionWeeks } from "./retention-rows";

const NOW = Date.UTC(2026, 11, 3, 15);

test("the range picker: days, a year by week, all time by month", () => {
  assert.equal(readGrowthRange("all"), "all");
  assert.equal(readGrowthRange("1y"), "30d");
  assert.deepEqual(growthDates("7d", NOW), { range: "7d", from: "2026-11-27", to: "2026-12-03", grain: "day" });
  assert.deepEqual(growthDates("12m", NOW), { range: "12m", from: "2025-12-04", to: "2026-12-03", grain: "week" });
  assert.deepEqual(growthDates("all", NOW), { range: "all", from: null, to: "2026-12-03", grain: "month" });
  assert.equal(readCohortWeeks("26"), 26);
  assert.equal(readCohortWeeks("9"), 12);
});

test("a summary with nothing in it reads zeros and nulls, never undefined", () => {
  const s = toGrowthSummary({ from: "2026-11-01", to: "2026-11-30" });
  assert.equal(s.usersTotal, 0);
  assert.equal(s.week.growth, null);
  assert.equal(s.compound.rate, null);
  assert.equal(s.compound.firstMonth, null);
  assert.equal(s.active.dauMau, null);
});

test("the funnel's shares start at the third step", () => {
  const f = toFunnel([
    { step: 2, name: "installs", value: 40 },
    { step: 1, name: "site_visitors", value: 1000 },
    { step: 3, name: "signups_started", value: 30 },
    { step: 4, name: "accounts_made", value: 20 },
    { step: 5, name: "extension_connected", value: 0 },
    { step: 6, name: "first_memory", value: 0 },
  ]);
  assert.deepEqual(f.map((s) => s.shareOfPrevious), [null, null, 0.75, 0.666667, 0, null]);
  assert.deepEqual(f.map((s) => s.ownCount), [true, true, false, false, false, false]);
  assert.equal(f[1].label, "Installs reported");
});

test("timings carry their sizes and shares", () => {
  const [ex, imp] = toTimings([
    { kind: "extract_all", ai: "all", runs: 2, units: 20, ms: 10000, avg_ms: "500.00", p50_ms: null, p90_ms: null, hist: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], chats: 20, failures: 5 },
    { kind: "context_import", ai: "all", runs: 4, units: 4, ms: 0, source_tokens: 10000, injected_tokens: 2500, memories: 12 },
  ]);
  assert.deepEqual([ex.avgMs, ex.failureShare, ex.memoriesPerRun], [500, 0.2, null]);
  assert.deepEqual([imp.compression, imp.memoriesPerRun, imp.hist.length], [0.25, 3, 12]);
});

test("the AI split joins the counts with each AI's p50", () => {
  const rows = toAiBreakdown(
    [
      { kind: "extract_chat", ai: "chatgpt", uses: 3, tokens_saved: 0 },
      { kind: "extract_chat", ai: "claude", uses: 9, tokens_saved: 0 },
      { kind: "context_import", ai: "claude", uses: 2, tokens_saved: 700 },
      { kind: "memory_built", ai: "", uses: 1, tokens_saved: 0 },
    ],
    toTimings([{ kind: "chat_save", ai: "chatgpt", p50_ms: 410 }, { kind: "chat_save", ai: "all", p50_ms: 380 }]),
  );
  assert.deepEqual(rows.map((r) => [r.ai, r.chatsSaved, r.memorySent, r.tokensSaved, r.chatSaveP50Ms]), [["claude", 9, 2, 700, null], ["chatgpt", 3, 0, 0, 410]]);
});

test("sign ups by utm source add up across sources, none last among equals", () => {
  assert.deepEqual(byUtmSource([
    { source: "organic", utmSource: null, signups: 4 },
    { source: "invite", utmSource: "x.com", signups: 1 },
    { source: "organic", utmSource: "x.com", signups: 2 },
    { source: "referral", utmSource: null, signups: 1 },
  ]), [{ utmSource: null, signups: 5 }, { utmSource: "x.com", signups: 3 }]);
});

test("cohorts become a grid with shares, and weeks an uninstall rate", () => {
  const [c] = toCohorts([
    { cohort: "2026-09-07", size: 4, week_n: 1, active: 1 },
    { cohort: "2026-09-07", size: 4, week_n: 0, active: 2 },
    { cohort: "2026-09-07", size: 4, week_n: 2, active: 1 },
  ]);
  assert.deepEqual(c, { cohort: "2026-09-07", size: 4, active: [2, 1, 1], shares: [0.5, 0.25, 0.25] });
  assert.deepEqual(toCohorts([{ cohort: "2026-09-14", size: 0, week_n: 0, active: 0 }])[0].shares, [null]);
  const [w] = toRetentionWeeks([{ week: "2026-11-02", uninstalls: 2, installs_alive: 8, uses_per_retained: null }]);
  assert.deepEqual([w.uninstallRate, w.usesPerRetained], [0.25, null]);
});

test("the New invite form is checked", () => {
  const form = (o: Record<string, string>) => (name: string) => ({ name: "Maya Collins", plan: "premium", duration: "forever", lang: "en", ...o })[name] ?? null;
  const ok = readInviteInput(form({ note: "  Thanks for the feedback.\r\nSee you soon.  ", company: " Fernhill   Creative " }), "2026-12-03");
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.deepEqual([ok.input.note, ok.input.company, ok.input.linkDays, ok.input.maxUses, ok.input.grantMonths], ["Thanks for the feedback.\nSee you soon.", "Fernhill Creative", 30, 1, null]);
  }
  const refusals: Record<string, string>[] = [
    { name: " " },
    { name: "x".repeat(61) },
    { plan: "team" },
    { duration: "months", months: "0" },
    { duration: "months", months: "37" },
    { duration: "until", until: "2026-12-03" },
    { duration: "until", until: "soon" },
    { ceiling: "10" },
    { ceiling: "100.01" },
    { ceiling: "abc" },
    { linkDays: "366" },
    { maxUses: "0" },
    { lang: "de" },
  ];
  for (const r of refusals) assert.equal(readInviteInput(form(r), "2026-12-03").ok, false, JSON.stringify(r));
  const until = readInviteInput(form({ duration: "until", until: "2027-03-31", ceiling: "$25", maxUses: "5", linkDays: "90", lang: "ja" }), "2026-12-03");
  assert.ok(until.ok && until.input.grantUntil === "2027-03-31" && until.input.ceilingMicros === 25_000_000 && until.input.maxUses === 5 && until.input.lang === "ja");
});

test("ceiling dollars are 10.01 to 100", () => {
  assert.deepEqual(readCeilingDollars(""), { ok: true, micros: null });
  assert.deepEqual(readCeilingDollars("10.01"), { ok: true, micros: 10_010_000 });
  assert.deepEqual(readCeilingDollars("100"), { ok: true, micros: 100_000_000 });
  assert.equal(readCeilingDollars("10.001").ok, false);
});

test("an invite row reads its plan and length", () => {
  const [r] = toInviteRows([{ id: "4", code: "AAAAAAAAAAAAAAAAAAAAA1", name: "Maya", lang: "xx", plan_id: "premium", grant_until: "2027-03-31", status: "odd", redemptions: null }]);
  assert.deepEqual([r.id, r.lang, r.status, r.redemptions], [4, "en", "created", []]);
  assert.equal(planLength(r), "Premium, until 2027-03-31");
  assert.equal(planLength({ planId: "premium", grantMonths: 1, grantUntil: null }), "Premium, 1 month");
  assert.equal(planLength({ planId: "ultra", grantMonths: null, grantUntil: null }), "Ultra, for good");
});
