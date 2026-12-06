import assert from "node:assert/strict";
import { test } from "node:test";

import { toTotals } from "./totals";
import { joinUsers, monthKey, numOrNull, sharingOnly, toPlans, withActivity, withoutFeatureCounts } from "./user-rows";

const profile = {
  id: "u1",
  username: "ada",
  plan_id: "free",
  status: "active",
  created_at: "2026-11-01T10:00:00Z",
  last_seen_at: null,
};

test("each column comes from its own table", () => {
  const [row] = joinUsers([{ ...profile, monthly_limit_micros: "20000000", lifetime_limit_micros: null }], {
    members: [{ user_id: "u1", org_id: "o1", role: "admin", org_name: "Acme" }],
    devices: [{ user_id: "u1" }, { user_id: "u1" }, { user_id: "u2" }],
    month: [{ user_id: "u1", requests: 4, cost_micros: "1500" }],
    totals: [{ user_id: "u1", tokens_saved: "9000", cost_micros: "8000" }],
    files: [{ user_id: "u1", bytes: 2048 }],
  });
  assert.deepEqual(row?.org, { id: "o1", name: "Acme", role: "admin" });
  assert.equal(row?.username, "ada");
  assert.equal(row && "email" in row, false);
  assert.equal(row?.devices, 2);
  assert.equal(row?.monthCostMicros, 1500);
  assert.equal(row?.monthRequests, 4);
  assert.equal(row?.lifetimeCostMicros, 8000);
  assert.equal(row?.tokensSaved, 9000);
  assert.equal(row?.memoryBytes, 2048);
  assert.equal(row?.monthlyLimitMicros, 20_000_000);
  assert.equal(row?.lifetimeLimitMicros, null);
});

test("an account with no other rows reads zero and no organization", () => {
  const [row] = joinUsers([profile], { members: [], devices: [], month: [], totals: [], files: [] });
  assert.equal(row?.org, null);
  assert.equal(row?.devices, 0);
  assert.equal(row?.lifetimeCostMicros, 0);
  assert.equal(row?.monthlyLimitMicros, null);
});

test("a limit of zero is a limit, not the plan's", () => {
  assert.equal(numOrNull(0), 0);
  assert.equal(numOrNull("0"), 0);
  assert.equal(numOrNull(null), null);
  assert.equal(numOrNull(undefined), null);
});

test("plans keep a null lifetime limit as none, and carry the daily and first build limits", () => {
  assert.deepEqual(
    toPlans([
      { id: "free", name: "Free", monthly_limit_micros: "5000000", lifetime_limit_micros: null, daily_limit_micros: null, first_build_limit_micros: 10_000_000 },
      { id: "ultra", name: "Ultra", monthly_limit_micros: 100_000_000, daily_limit_micros: "2000000", first_build_limit_micros: "10000000" },
    ]),
    [
      { id: "free", name: "Free", monthlyLimitMicros: 5_000_000, lifetimeLimitMicros: null, dailyLimitMicros: null, firstBuildLimitMicros: 10_000_000 },
      { id: "ultra", name: "Ultra", monthlyLimitMicros: 100_000_000, lifetimeLimitMicros: null, dailyLimitMicros: 2_000_000, firstBuildLimitMicros: 10_000_000 },
    ],
  );
});

test("an account's own daily limits and its first build are kept, null when unset", () => {
  const parts = { members: [], devices: [], month: [], totals: [], files: [] };
  const [own] = joinUsers([{ ...profile, daily_limit_micros: "3000000", first_build_limit_micros: "0", first_build_at: "2026-11-02T10:00:00Z" }], parts);
  assert.deepEqual([own?.dailyLimitMicros, own?.firstBuildLimitMicros, own?.firstBuildAt], [3_000_000, 0, "2026-11-02T10:00:00Z"]);
  const [plain] = joinUsers([profile], parts);
  assert.deepEqual([plain?.dailyLimitMicros, plain?.firstBuildLimitMicros, plain?.firstBuildAt], [null, null, null]);
});

test("the month is the first of the month in UTC", () => {
  assert.equal(monthKey(Date.parse("2026-11-30T23:59:59Z")), "2026-11-01");
  assert.equal(monthKey(Date.parse("2026-01-01T00:00:00Z")), "2026-01-01");
});

test("a page row carries its activity, display name and choice, in the page's order", () => {
  const parts = { members: [], devices: [], month: [], totals: [{ user_id: "u2", tokens_saved: 0, cost_micros: "500" }], files: [] };
  const base = joinUsers([{ ...profile, id: "u2", username: "theo" }, profile], parts);
  const act = [
    { id: "u1", displayName: null, shareUsage: true, chatsSaved: 4, memorySent: 1, tokensSent: 90, aiTokens: 7, periodCostMicros: 30 },
    { id: "u2", displayName: null, shareUsage: true, chatsSaved: 9, memorySent: 0, tokensSent: 0, aiTokens: 0, periodCostMicros: 60 },
  ];
  const rows = withActivity(base, [{ id: "u1", display_name: "Ada Park", share_usage: false }, { id: "u2" }], act, true);
  // Ada turned usage statistics off: her feature counts read 0, her spend is billing and stays.
  assert.deepEqual(rows.map((r) => [r.id, r.displayName, r.shareUsage, r.chatsSaved, r.tokensSent, r.periodCostMicros]), [
    ["u2", null, true, 9, 0, 60],
    ["u1", "Ada Park", false, 0, 0, 30],
  ]);
  // The account actions still read the row's own fields.
  assert.equal(rows[0]?.lifetimeCostMicros, 500);
  assert.equal(rows[0] && "email" in rows[0], false);
});

test("before the migration a page row has no activity and shows its lifetime spend", () => {
  const base = joinUsers([profile], { members: [], devices: [], month: [], totals: [{ user_id: "u1", tokens_saved: 0, cost_micros: 800 }], files: [] });
  const [row] = withActivity(base, [{ id: "u1" }], [], false);
  assert.deepEqual([row?.chatsSaved, row?.tokensSent, row?.periodCostMicros, row?.shareUsage], [0, 0, 800, true]);
});

test("a person who turned usage statistics off carries no feature count, even one kept from before", () => {
  const parts = { members: [], devices: [], month: [], totals: [{ user_id: "u1", tokens_saved: "7000", cost_micros: "900" }], files: [] };
  const base = joinUsers([profile], parts);
  // The database still holds their counts from before the switch.
  const act = [{ id: "u1", displayName: null, shareUsage: false, chatsSaved: 41, memorySent: 6, tokensSent: 52000, aiTokens: 300, periodCostMicros: 900 }];
  const [row] = withActivity(base, [{ id: "u1", share_usage: false }], act, true);
  assert.deepEqual([row?.chatsSaved, row?.memorySent, row?.tokensSent, row?.tokensSaved], [0, 0, 0, 0]);
  assert.deepEqual([row?.aiTokens, row?.periodCostMicros, row?.lifetimeCostMicros, row?.shareUsage], [300, 900, 900, false]);
  // The database's own answer that they do not share is enough, whatever the profile read says.
  const [again] = withActivity(base, [{ id: "u1" }], act, true);
  assert.deepEqual([again?.shareUsage, again?.chatsSaved, again?.tokensSent], [false, 0, 0]);
});

test("a person's running feature counts read 0 once they stop sharing; billing and the memory file stay", () => {
  const t = toTotals({ requests: 5, input_tokens: 10, output_tokens: 4, cost_micros: 77, tokens_saved: 900, context_imports: 3, transfers: 2, extractions: 8, cori_chats: 1, action_runs: 4, memories: 12, chats: 6, storage_bytes: 99 });
  assert.deepEqual(withoutFeatureCounts(t, true), t);
  const off = withoutFeatureCounts(t, false);
  assert.deepEqual([off.tokensSaved, off.contextImports, off.transfers, off.extractions, off.coriChats, off.actionRuns], [0, 0, 0, 0, 0, 0]);
  assert.deepEqual([off.requests, off.tokensUsed, off.costMicros, off.memories, off.chats, off.storageBytes], [5, 14, 77, 12, 6, 99]);
});

test("the top list by tokens saved leaves out the people who do not share", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
  assert.deepEqual(sharingOnly(rows, [{ id: "a" }, { id: "b", share_usage: false }, { id: "c", share_usage: true }], 2).map((r) => r.id), ["a", "c"]);
  assert.deepEqual(sharingOnly(rows, []).map((r) => r.id), ["a", "b", "c", "d"]);
});
