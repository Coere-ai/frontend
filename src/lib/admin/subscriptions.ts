import "server-only";

import { avatarsFor } from "@/lib/account/avatar-read";
import { supabase } from "@/lib/supabase";

import { readPaid, readPlanPrices, readRecentPayments, readRevenue, readSubscriptions, type RevenueTotals } from "./billing";
import { sumByDay, windowStart, type DayPoint } from "./by-day";
import { readAll } from "./read-all";
import { num } from "./totals";
import { monthKey } from "./user-rows";
import { readPlans } from "./users";

/**
 * /admin/subscriptions (docs/admin.md 16): every plan with its price and
 * how many accounts it has, the accounts that used AI this month (and every
 * live subscription) with how much of their monthly limit they used, what
 * they cost and what they paid, the newest payments, and money in by day.
 * There is no billing yet, so what was paid reads $0 and the payments list
 * is empty; before migration 20261217000000_billing, `billingReady` is false.
 */

/** The most accounts the list holds: the heaviest users of the month come first. */
export const SUBSCRIBERS_MAX = 300;

export interface SubscriberRow {
  id: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  plan: string;
  /** The subscription's status, or null for an account with none. */
  status: "trialing" | "active" | "past_due" | "canceled" | null;
  monthCostMicros: number;
  /** The monthly limit that holds: the account's own, else its plan's. */
  limitMicros: number | null;
  lifetimeCostMicros: number;
  paidMicros: number;
  renewsAt: string | null;
}

export interface PlanSummary {
  id: string;
  name: string;
  priceMicros: number;
  monthlyLimitMicros: number;
  accounts: number;
}

export interface SubscriptionsPayload {
  billingReady: boolean;
  revenue: RevenueTotals;
  plans: PlanSummary[];
  rows: SubscriberRow[];
  counts: { accounts: number; usedThisMonth: number; nearLimit: number; atLimit: number; monthCostMicros: number; lifetimeCostMicros: number };
  payments: { id: string; username: string | null; userId: string | null; amountMicros: number; kind: "charge" | "refund"; source: string; createdAt: string }[];
  revenueByDay: DayPoint[];
}

const ZERO: RevenueTotals = { lifetimeMicros: 0, monthMicros: 0, paying: 0, subscriptions: 0, mrrMicros: 0 };

export async function loadSubscriptions(now: number = Date.now()): Promise<SubscriptionsPayload> {
  const db = supabase();
  const month = monthKey(now);
  const [plans, prices, revenue, subs, monthRows, payments, paidDays, used, monthDays, allDays] = await Promise.all([
    readPlans(),
    readPlanPrices(),
    readRevenue(),
    readSubscriptions(null),
    db.from("usage_monthly").select("user_id, cost_micros").eq("month", month).gt("cost_micros", 0).order("cost_micros", { ascending: false }).limit(SUBSCRIBERS_MAX),
    readRecentPayments(50),
    db.from("payments").select("created_at, amount_micros").gte("created_at", windowStart(365, now)).limit(20000),
    db.from("usage_monthly").select("user_id", { count: "exact", head: true }).eq("month", month).gt("cost_micros", 0),
    db.from("daily_totals").select("cost_micros").gte("day", month),
    readAll<{ cost_micros: unknown }>((a, b) => db.from("daily_totals").select("cost_micros").order("day").range(a, b), 1000),
  ]);
  for (const r of [monthRows, used, monthDays]) if (r.error) throw new Error(`month usage read failed: ${r.error.code}`);

  const planCounts = await Promise.all(plans.map((p) => db.from("profiles").select("id", { count: "exact", head: true }).eq("plan_id", p.id)));
  for (const c of planCounts) if (c.error) throw new Error(`plan count read failed: ${c.error.code}`);

  const monthCost = new Map((monthRows.data ?? []).map((r) => [r.user_id as string, num(r.cost_micros)]));
  const ids = [...new Set([...monthCost.keys(), ...[...(subs?.values() ?? [])].filter((s) => s.status !== "canceled").map((s) => s.userId)])].slice(0, SUBSCRIBERS_MAX);

  const [profiles, totals, paid, avatars] = ids.length
    ? await Promise.all([
        db.from("profiles").select("id, username, display_name, plan_id, monthly_limit_micros").in("id", ids),
        db.from("user_totals").select("user_id, cost_micros").in("user_id", ids),
        readPaid(ids),
        avatarsFor(ids),
      ])
    : [null, null, new Map(), new Map<string, string>()];
  for (const r of [profiles, totals]) if (r?.error) throw new Error(`account read failed: ${r.error.code}`);

  const planLimit = new Map(plans.map((p) => [p.id, p.monthlyLimitMicros]));
  const lifetime = new Map((totals?.data ?? []).map((t) => [t.user_id as string, num(t.cost_micros)]));
  const rows: SubscriberRow[] = (profiles?.data ?? []).map((p) => {
    const id = p.id as string;
    const s = subs?.get(id);
    const own = p.monthly_limit_micros === null || p.monthly_limit_micros === undefined ? null : num(p.monthly_limit_micros);
    return {
      id,
      username: (p.username as string | null) ?? null,
      displayName: (p.display_name as string | null) ?? null,
      avatarUrl: avatars.get(id) ?? null,
      plan: p.plan_id as string,
      status: s?.status ?? null,
      monthCostMicros: monthCost.get(id) ?? 0,
      limitMicros: own ?? planLimit.get(p.plan_id as string) ?? null,
      lifetimeCostMicros: lifetime.get(id) ?? 0,
      paidMicros: paid?.get(id)?.paidMicros ?? 0,
      renewsAt: s?.renewsAt ?? null,
    };
  });
  const share = (r: SubscriberRow) => (r.limitMicros && r.limitMicros > 0 ? r.monthCostMicros / r.limitMicros : 0);
  rows.sort((a, b) => share(b) - share(a) || b.monthCostMicros - a.monthCostMicros);

  const payers = payments?.length ? await db.from("profiles").select("id, username").in("id", [...new Set(payments.map((p) => p.userId).filter((x): x is string => !!x))]) : null;
  const nameOf = new Map((payers?.data ?? []).map((p) => [p.id as string, (p.username as string | null) ?? null]));

  return {
    billingReady: revenue !== null && subs !== null && payments !== null,
    revenue: revenue ?? ZERO,
    plans: plans.map((p, i) => ({ id: p.id, name: p.name, priceMicros: prices.get(p.id) ?? 0, monthlyLimitMicros: p.monthlyLimitMicros, accounts: planCounts[i]?.count ?? 0 })),
    rows,
    counts: {
      accounts: planCounts.reduce((n, c) => n + (c.count ?? 0), 0),
      usedThisMonth: used.count ?? monthCost.size,
      nearLimit: rows.filter((r) => share(r) >= 0.8 && share(r) < 1).length,
      atLimit: rows.filter((r) => share(r) >= 1).length,
      monthCostMicros: (monthDays.data ?? []).reduce((s, d) => s + num(d.cost_micros), 0),
      lifetimeCostMicros: allDays.reduce((s, d) => s + num(d.cost_micros), 0),
    },
    payments: (payments ?? []).map((p) => ({ id: p.id, userId: p.userId, username: p.userId ? (nameOf.get(p.userId) ?? null) : null, amountMicros: p.amountMicros, kind: p.kind, source: p.source, createdAt: p.createdAt })),
    revenueByDay: paidDays.error ? [] : sumByDay(paidDays.data ?? [], (r) => (r.created_at as string).slice(0, 10), (r) => num(r.amount_micros), 365, now),
  };
}
