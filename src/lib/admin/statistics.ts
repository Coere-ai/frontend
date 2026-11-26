import "server-only";

import { supabase } from "@/lib/supabase";

import {
  isMissing,
  rangeDates,
  toActivityDays,
  toActivityTotals,
  toBreakdown,
  toPeak,
  yearDates,
  type RangeKey,
} from "./activity";
import { readAll } from "./read-all";
import { memoryBytes, readStorageUsage } from "./storage-usage";
import { sharingOnly } from "./user-rows";
import { dailySeries, num, sumDaily, topBy, type DailyTotalsRow } from "./totals";
import type { ActivityPayload, StatisticsPayload } from "./types";

/**
 * The Statistics page (docs/accounts.md 9 and 15). Every number is added up
 * in the database: the levels by admin_levels(), the memory bucket's size
 * by admin_storage_totals(), the range's activity by the admin_activity_*
 * readers over the rollups, the lifetime flows over daily_totals, one row a
 * day. No read sends the server a row per account: the most it reads is a
 * day a row and the top lists. The levels and the bucket size still add up
 * a row per account inside the database, which perf-activity.mjs times at
 * 100,000 accounts.
 */

/** About thirteen months, so the year view has every day of twelve calendar months. */
export const STAT_DAYS = 400;

type Rpc = { data: unknown; error: { code?: string; message?: string } | null };

const rowsOf = (r: Rpc): Record<string, unknown>[] => (Array.isArray(r.data) ? (r.data as Record<string, unknown>[]) : r.data ? [r.data as Record<string, unknown>] : []);

function fail(what: string, r: { error: { code?: string } | null }): never {
  throw new Error(`${what} read failed: ${r.error?.code ?? "unknown"}`);
}

/**
 * The memory bucket's size from admin_storage_totals(), one row a bucket.
 * Before migration 20261126300000_admin_people only admin_storage_usage()
 * is there, with a row for each account's folder.
 */
async function readMemoryBytes(): Promise<number> {
  const r = (await supabase().rpc("admin_storage_totals")) as Rpc;
  if (isMissing(r.error)) return memoryBytes(await readStorageUsage());
  if (r.error) fail("storage totals", r);
  return num(rowsOf(r).find((b) => b.bucket_id === "memory")?.bytes);
}

/** More than the ten shown, so the top list stays full once the people who do not share are left out. */
const TOP_READ = 30;

export async function loadStatistics(): Promise<StatisticsPayload> {
  const db = supabase();
  const [daily, levels, storageBytes, topUsers, topOrgs] = await Promise.all([
    readAll<DailyTotalsRow>((a, b) => db.from("daily_totals").select("*").order("day").range(a, b), 20_000),
    db.rpc("admin_levels"),
    readMemoryBytes(),
    db.from("user_totals").select("user_id, tokens_saved").order("tokens_saved", { ascending: false }).limit(TOP_READ),
    db.from("org_totals").select("org_id, tokens_saved").order("tokens_saved", { ascending: false }).limit(10),
  ]);
  for (const r of [topUsers, topOrgs]) if (r.error) fail("statistics", r);
  if (levels.error && !isMissing(levels.error)) fail("levels", levels);

  // Before migration 20261126300000_admin_people: the two counts PostgREST can give alone, and no levels.
  let level = levels.error ? null : rowsOf(levels)[0] ?? null;
  if (!level) {
    const [accounts, orgs] = await Promise.all([
      db.from("profiles").select("id", { count: "exact", head: true }),
      db.from("organizations").select("id", { count: "exact", head: true }),
    ]);
    for (const r of [accounts, orgs]) if (r.error) fail("statistics", r);
    level = { accounts: accounts.count ?? 0, organizations: orgs.count ?? 0, memories: null, chats: null };
  }

  const userIds = (topUsers.data ?? []).map((r) => r.user_id as string);
  const orgIds = (topOrgs.data ?? []).map((r) => r.org_id as string);
  type Person = { id: string; username: string | null; share_usage?: boolean | null };
  const none = { data: [] as Person[], error: null };
  const [shared, names] = await Promise.all([
    userIds.length ? db.from("profiles").select("id, username, share_usage").in("id", userIds) : Promise.resolve(none),
    orgIds.length ? db.from("organizations").select("id, name").in("id", orgIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  // Before the activity migration there is no usage statistics choice: everyone shares.
  const people = shared.error?.code === "42703" ? await db.from("profiles").select("id, username").in("id", userIds) : shared;
  if (people.error) fail("statistics", people);
  const peopleRows = (people.data ?? []) as Person[];
  const person = new Map(peopleRows.map((p) => [p.id, p.username ?? "An account"]));
  // Tokens saved is a feature count: someone who turned usage statistics off has no place in the list.
  const listed = sharingOnly(
    (topUsers.data ?? []).map((r) => ({ id: r.user_id as string, tokensSaved: num(r.tokens_saved) })),
    peopleRows,
  );
  const orgName = new Map((names.data ?? []).map((o) => [o.id as string, o.name as string]));

  const flows = sumDaily(daily);
  return {
    totals: {
      accounts: num(level.accounts),
      organizations: num(level.organizations),
      costMicros: flows.costMicros,
      tokensUsed: flows.tokensUsed,
      tokensSaved: flows.tokensSaved,
      memories: level.memories === null ? null : num(level.memories),
      chats: level.chats === null ? null : num(level.chats),
      contextImports: flows.contextImports,
      transfers: flows.transfers,
      extractions: flows.extractions,
      coriChats: flows.coriChats,
      actionRuns: flows.actionRuns,
      storageBytes,
      requests: flows.requests,
    },
    daily: dailySeries(daily, STAT_DAYS),
    topAccounts: topBy(
      listed.map((r) => ({ id: r.id, name: person.get(r.id) ?? "A deleted account", tokensSaved: r.tokensSaved })),
      (r) => r.tokensSaved,
    ),
    topOrgs: topBy(
      (topOrgs.data ?? []).map((r) => ({ id: r.org_id as string, name: orgName.get(r.org_id as string) ?? "An organization", tokensSaved: num(r.tokens_saved) })),
      (r) => r.tokensSaved,
    ),
  };
}

/**
 * The range's activity in time zone `tz`, from five reads of the rollups,
 * all at once. Before migration 20261126100000_activity it answers ready
 * false with nothing in it. A zone Postgres does not know (22023) is read
 * again in UTC, and the answer says so.
 */
export async function loadActivity(range: RangeKey, tz: string, now: number = Date.now()): Promise<ActivityPayload> {
  const db = supabase();
  const r = rangeDates(range, now);
  const year = yearDates(now);
  const peakIn = (zone: string) => db.rpc("admin_activity_peak", { p_from: r.from, p_to: r.to, p_tz: zone });
  const [totals, before, days, peakFirst, breakdown] = (await Promise.all([
    db.rpc("admin_activity_totals", { p_from: r.from, p_to: r.to }),
    db.rpc("admin_activity_totals", { p_from: r.beforeFrom, p_to: r.beforeTo }),
    db.rpc("admin_activity_days", { p_from: year.from, p_to: year.to }),
    peakIn(tz),
    db.rpc("admin_activity_breakdown", { p_from: r.from, p_to: r.to, p_grain: "all" }),
  ])) as Rpc[];
  let peak = peakFirst!;
  let zone = tz;
  if (peak.error?.code === "22023" && tz !== "UTC") {
    zone = "UTC";
    peak = (await peakIn("UTC")) as Rpc;
  }
  const all = [totals!, before!, days!, peak, breakdown!];
  if (all.some((x) => isMissing(x.error))) {
    return { ready: false, range: r, tz: zone, totals: toActivityTotals(null), before: toActivityTotals(null), year: [], peak: [], breakdown: [] };
  }
  for (const x of all) if (x.error) fail("activity", x);
  return {
    ready: true,
    range: r,
    tz: zone,
    totals: toActivityTotals(rowsOf(totals!)[0]),
    before: toActivityTotals(rowsOf(before!)[0]),
    year: toActivityDays(rowsOf(days!)),
    peak: toPeak(rowsOf(peak)),
    breakdown: toBreakdown(rowsOf(breakdown!)),
  };
}

/** The range's days alone, for the CSV: the days table needs no other reader. */
export async function loadActivityDays(range: RangeKey, now: number = Date.now()) {
  const r = rangeDates(range, now);
  const res = (await supabase().rpc("admin_activity_days", { p_from: r.from, p_to: r.to })) as Rpc;
  if (isMissing(res.error)) return null;
  if (res.error) fail("activity days", res);
  return { range: r, days: toActivityDays(rowsOf(res)) };
}
