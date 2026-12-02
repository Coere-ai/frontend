import "server-only";

import { supabase } from "@/lib/supabase";

import { windowStart } from "./by-day";
import { readCeilingInForce, withCeiling } from "./ceiling-read";
import { parseCostRange, rangeStart, sumFromDay, toAccountUsage, toModelUsage, totalUsage } from "./cost";
import { storageMonthMicros } from "./money";
import { readAll } from "./read-all";
import { STAT_DAYS } from "./statistics";
import { readStorageTotals } from "./storage-usage";
import { dailySeries, type DailyTotalsRow } from "./totals";
import type { CostPayload } from "./types";
import { monthKey } from "./user-rows";

/**
 * /admin/cost. Spend by day comes from daily_totals, which keeps a deleted
 * account's spend. The split by model and the top accounts come from two
 * functions that add the range up in the database (admin_usage_by_model,
 * admin_top_accounts), so a busy month never means reading every call.
 * Storage is priced from the buckets' own size, one row a bucket
 * (admin_storage_totals), since the page polls each minute.
 */

/** How many accounts the database sends for each of cost, tokens and requests. */
const TOP_ACCOUNTS = 50;

export async function loadCost(rawRange: string | null): Promise<CostPayload> {
  const db = supabase();
  const range = parseCostRange(rawRange);
  const from = rangeStart(range);
  const [days, models, accounts, storage, ceiling] = await Promise.all([
    readAll<DailyTotalsRow>((a, b) => db.from("daily_totals").select("day, cost_micros").gte("day", windowStart(STAT_DAYS).slice(0, 10)).order("day").range(a, b), 1000),
    db.rpc("admin_usage_by_model", { p_from: from }),
    db.rpc("admin_top_accounts", { p_from: from, p_limit: TOP_ACCOUNTS }),
    readStorageTotals(),
    readCeilingInForce(),
  ]);
  if (models.error) throw new Error(`admin_usage_by_model failed: ${models.error.code}`);
  if (accounts.error) throw new Error(`admin_top_accounts failed: ${accounts.error.code}`);
  const daily = dailySeries(days, STAT_DAYS).map((d) => ({ date: d.date, count: d.costMicros }));
  const byModel = toModelUsage((models.data ?? []) as Record<string, unknown>[]);
  const accountRows = (accounts.data ?? []) as Record<string, unknown>[];
  const ids = [...new Set(accountRows.map((r) => r.user_id).filter((id): id is string => typeof id === "string"))];
  const none = { data: [], error: null };
  const [people, months] = await Promise.all([
    ids.length ? db.from("profiles").select("id, username").in("id", ids) : none,
    // Each account's whole month, first build included, for the ceiling beside its limits.
    ids.length && ceiling.enforced ? db.from("usage_monthly").select("user_id, cost_micros").eq("month", monthKey()).in("user_id", ids) : none,
  ]);
  if (people.error) throw new Error(`profiles read failed: ${people.error.code}`);
  if (months.error) throw new Error(`usage_monthly read failed: ${months.error.code}`);
  const usernames = new Map((people.data ?? []).map((p) => [p.id as string, (p.username as string | null) ?? null]));
  const monthCost = new Map((months.data ?? []).map((m) => [m.user_id as string, Number(m.cost_micros) || 0]));
  const storageBytes = storage.reduce((s, b) => s + b.bytes, 0);

  return {
    range,
    from,
    daily,
    monthMicros: sumFromDay(daily, monthKey()),
    todayMicros: daily.at(-1)?.count ?? 0,
    byModel,
    total: totalUsage(byModel),
    accounts: toAccountUsage(accountRows, usernames).map((a) => ({ ...a, spend: withCeiling(a.spend, ceiling, monthCost.get(a.id) ?? 0) })),
    storageBytes,
    storageMonthMicros: storageMonthMicros(storageBytes),
  };
}
