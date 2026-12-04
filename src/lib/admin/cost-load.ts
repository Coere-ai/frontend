import "server-only";

import { supabase } from "@/lib/supabase";

import { windowStart } from "./by-day";
import { readCeilingInForce, withCeiling } from "./ceiling-read";
import { hourLines, kindSplit, kindStart, modelName, monthCompare, parseCostRange, rangeStart, toAccountUsage, toModelUsage, totalUsage } from "./cost";
import { costView } from "./cost-range";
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
 *
 * Spending adds each model's spend by day, read from usage_model_daily (a
 * row per day and model, so a year is a few thousand rows at most), and
 * the split by kind of call from admin_usage_by_kind, which the admin
 * readers migration adds. That reader adds up usage_events itself, so all
 * time reads only its last days (kindStart). The split is optional: before
 * the migration, or when the read fails, it is null and the page says so,
 * and every other figure still shows.
 *
 * The range drives the whole page: Spent and the chart cover the range's
 * own days (cost-range.ts). All time reads every row of daily_totals and
 * usage_model_daily, a row a day and a row a day and model, so it stays a
 * few thousand rows; its chart starts at the first day with spend. Today
 * adds up its own calls by hour from usage_events, capped, and falls back
 * to one bar for the day when the read fails or reaches the cap.
 */

/** How many accounts the database sends for each of cost, tokens and requests. */
const TOP_ACCOUNTS = 50;

/** The most calls today's hourly chart adds up; past it the day is one bar. */
const HOUR_EVENTS = 20_000;

/** Today's calls by hour, or null when there are none, the read fails or it reaches the cap. */
async function readTodayHours(db: ReturnType<typeof supabase>, day: string) {
  try {
    const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString();
    const rows = await readAll<Record<string, unknown>>(
      (a, b) => db.from("usage_events").select("id, created_at, model, cost_micros").gte("created_at", `${day}T00:00:00Z`).lt("created_at", next).order("id").range(a, b),
      HOUR_EVENTS,
    );
    if (!rows.length || rows.length >= HOUR_EVENTS) return null;
    return hourLines(rows, day, modelName);
  } catch (e) {
    console.error("[/api/admin/cost] hourly read failed:", e instanceof Error ? e.message : "unknown");
    return null;
  }
}

export async function loadCost(rawRange: string | null): Promise<CostPayload> {
  const db = supabase();
  const range = parseCostRange(rawRange);
  const now = Date.now();
  const from = rangeStart(range, now);
  const kindFrom = kindStart(from, now);
  const first = windowStart(STAT_DAYS, now).slice(0, 10);
  const today = new Date(now).toISOString().slice(0, 10);
  // All time reads every day; any other range the last STAT_DAYS, which hold its comparison too.
  const daysFrom = range === "all" ? null : first;
  const [days, models, accounts, storage, kinds, modelRows, ceiling, hours] = await Promise.all([
    readAll<DailyTotalsRow>((a, b) => {
      const q = db.from("daily_totals").select("day, cost_micros");
      return (daysFrom ? q.gte("day", daysFrom) : q).order("day").range(a, b);
    }),
    db.rpc("admin_usage_by_model", { p_from: from }),
    db.rpc("admin_top_accounts", { p_from: from, p_limit: TOP_ACCOUNTS }),
    readStorageTotals(),
    db.rpc("admin_usage_by_kind", { p_from: kindFrom }),
    readAll<Record<string, unknown>>((a, b) => {
      const q = db.from("usage_model_daily").select("day, model, cost_micros");
      return (from ? q.gte("day", from) : q).order("day").order("model").range(a, b);
    }),
    readCeilingInForce(),
    range === "today" ? readTodayHours(db, today) : Promise.resolve(null),
  ]);
  if (models.error) throw new Error(`admin_usage_by_model failed: ${models.error.code}`);
  if (accounts.error) throw new Error(`admin_top_accounts failed: ${accounts.error.code}`);
  const split = kindSplit(kinds);
  if (split.kindState === "failed") console.error("[/api/admin/cost] admin_usage_by_kind failed:", kinds.error?.code ?? "unknown");
  const daily = dailySeries(days, STAT_DAYS, now).map((d) => ({ date: d.date, count: d.costMicros }));
  const byModel = toModelUsage((models.data ?? []) as Record<string, unknown>[]);
  const accountRows = (accounts.data ?? []) as Record<string, unknown>[];
  const ids = [...new Set(accountRows.map((r) => r.user_id).filter((id): id is string => typeof id === "string"))];
  const none = { data: [], error: null };
  const [people, months, ceilings] = await Promise.all([
    ids.length ? db.from("profiles").select("id, username").in("id", ids) : none,
    // Each account's whole month, first build included, for the ceiling beside its limits.
    ids.length && ceiling.enforced ? db.from("usage_monthly").select("user_id, cost_micros").eq("month", monthKey()).in("user_id", ids) : none,
    // Each account's own ceiling, raised by a live free plan (migration 14); before it, the site's.
    ids.length && ceiling.enforced ? db.rpc("account_ceilings", { p_users: ids }) : none,
  ]);
  const ownCeiling = new Map(
    (ceilings.error ? [] : ((ceilings.data ?? []) as { user_id: string; ceiling_micros: unknown }[])).map((c) => [c.user_id, Number(c.ceiling_micros) || ceiling.micros]),
  );
  if (people.error) throw new Error(`profiles read failed: ${people.error.code}`);
  if (months.error) throw new Error(`usage_monthly read failed: ${months.error.code}`);
  const usernames = new Map((people.data ?? []).map((p) => [p.id as string, (p.username as string | null) ?? null]));
  const monthCost = new Map((months.data ?? []).map((m) => [m.user_id as string, Number(m.cost_micros) || 0]));
  const storageBytes = storage.reduce((s, b) => s + b.bytes, 0);
  const month = monthCompare(daily, now);
  const view = costView(range, days, modelRows, hours, now);

  return {
    range,
    from,
    daily,
    monthMicros: month.monthMicros,
    todayMicros: month.todayMicros,
    yesterdayMicros: month.yesterdayMicros,
    lastMonthMicros: month.lastMonthMicros,
    lastSameDaysMicros: month.lastSameDaysMicros,
    byKind: split.byKind,
    kindState: split.kindState,
    kindFrom,
    spent: view.spent,
    chart: view.chart,
    byModel,
    total: totalUsage(byModel),
    accounts: toAccountUsage(accountRows, usernames).map((a) => ({ ...a, spend: withCeiling(a.spend, { ...ceiling, micros: ownCeiling.get(a.id) ?? ceiling.micros }, monthCost.get(a.id) ?? 0) })),
    storageBytes,
    storageMonthMicros: storageMonthMicros(storageBytes),
  };
}
