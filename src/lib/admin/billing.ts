import "server-only";

import { supabase } from "@/lib/supabase";

import { num } from "./totals";
import type { UserDetailPayload } from "./types";

/**
 * What each account paid, from migration 20261217000000_billing (docs/admin.md
 * 16). There is no billing yet, so every read answers null before the
 * migration has run, and zeros after it until the first payment. A page
 * reads null as "not yet" and shows $0.
 */

/** The codes PostgREST and Postgres answer for a table, a column or a function that is not there yet. */
export function billingMissing(error: { code?: string | null } | null | undefined): boolean {
  return !!error && ["PGRST202", "PGRST204", "PGRST205", "42883", "42703", "42P01"].includes(error.code ?? "");
}

export interface PaidRow {
  paidMicros: number;
  charges: number;
  lastPaidAt: string | null;
}

/** What each of these accounts paid, refunds taken off; null before the migration. Accounts that never paid are left out. */
export async function readPaid(ids: readonly string[]): Promise<Map<string, PaidRow> | null> {
  if (!ids.length) return new Map();
  const { data, error } = await supabase().rpc("admin_payments", { p_ids: ids });
  if (billingMissing(error)) return null;
  if (error) throw new Error(`payments read failed: ${error.code}`);
  return new Map(
    ((data ?? []) as Record<string, unknown>[]).map((r) => [String(r.user_id), { paidMicros: num(r.paid_micros), charges: num(r.charges), lastPaidAt: (r.last_paid_at as string | null) ?? null }]),
  );
}

export interface RevenueTotals {
  lifetimeMicros: number;
  monthMicros: number;
  /** Accounts that ever paid. */
  paying: number;
  /** Live subscriptions: trialing, active or past due. */
  subscriptions: number;
  /** What the active subscriptions bring in a month; a yearly price counts a twelfth. */
  mrrMicros: number;
}

/** The totals over every account; null before the migration. */
export async function readRevenue(): Promise<RevenueTotals | null> {
  const { data, error } = await supabase().rpc("admin_revenue");
  if (billingMissing(error)) return null;
  if (error) throw new Error(`revenue read failed: ${error.code}`);
  const r = ((Array.isArray(data) ? data[0] : data) ?? {}) as Record<string, unknown>;
  return { lifetimeMicros: num(r.lifetime_micros), monthMicros: num(r.month_micros), paying: num(r.paying), subscriptions: num(r.subscriptions), mrrMicros: num(r.mrr_micros) };
}

export interface SubscriptionRow {
  userId: string;
  planId: string;
  status: "trialing" | "active" | "past_due" | "canceled";
  priceMicros: number;
  interval: "month" | "year";
  startedAt: string;
  renewsAt: string | null;
}

/** The subscriptions of these accounts, or every one when `ids` is null; null before the migration. */
export async function readSubscriptions(ids: readonly string[] | null): Promise<Map<string, SubscriptionRow> | null> {
  if (ids && !ids.length) return new Map();
  let q = supabase().from("subscriptions").select("user_id, plan_id, status, price_micros, billing_interval, started_at, renews_at").limit(5000);
  if (ids) q = q.in("user_id", ids as string[]);
  const { data, error } = await q;
  if (billingMissing(error)) return null;
  if (error) throw new Error(`subscriptions read failed: ${error.code}`);
  return new Map(
    (data ?? []).map((r) => [
      r.user_id as string,
      {
        userId: r.user_id as string,
        planId: r.plan_id as string,
        status: r.status as SubscriptionRow["status"],
        priceMicros: num(r.price_micros),
        interval: r.billing_interval === "year" ? "year" : "month",
        startedAt: r.started_at as string,
        renewsAt: (r.renews_at as string | null) ?? null,
      },
    ]),
  );
}

export interface PaymentRow {
  id: string;
  userId: string | null;
  amountMicros: number;
  kind: "charge" | "refund";
  source: string;
  planId: string | null;
  createdAt: string;
}

/** The newest payments, at most `limit`; null before the migration. */
export async function readRecentPayments(limit: number): Promise<PaymentRow[] | null> {
  const { data, error } = await supabase().from("payments").select("id, user_id, amount_micros, kind, source, plan_id, created_at").order("created_at", { ascending: false }).limit(limit);
  if (billingMissing(error)) return null;
  if (error) throw new Error(`payments read failed: ${error.code}`);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    userId: (r.user_id as string | null) ?? null,
    amountMicros: num(r.amount_micros),
    kind: r.kind === "refund" ? "refund" : "charge",
    source: r.source as string,
    planId: (r.plan_id as string | null) ?? null,
    createdAt: r.created_at as string,
  }));
}

/** Each plan's list price a month, by plan id; empty before the migration. */
export async function readPlanPrices(): Promise<Map<string, number>> {
  const { data, error } = await supabase().from("plans").select("id, price_micros");
  if (billingMissing(error)) return new Map();
  if (error) throw new Error(`plan prices read failed: ${error.code}`);
  return new Map((data ?? []).map((r) => [r.id as string, num(r.price_micros)]));
}

/** One account's billing for its page: what it paid, its subscription and its newest payments. */
export async function readAccountBilling(id: string): Promise<UserBilling> {
  const db = supabase();
  const [paid, subs, list] = await Promise.all([
    readPaid([id]),
    readSubscriptions([id]),
    db.from("payments").select("id, amount_micros, kind, source, created_at").eq("user_id", id).order("created_at", { ascending: false }).limit(50),
  ]);
  const listMissing = billingMissing(list.error);
  if (list.error && !listMissing) throw new Error(`payments read failed: ${list.error.code}`);
  const p = paid?.get(id);
  const s = subs?.get(id) ?? null;
  return {
    ready: paid !== null && subs !== null && !listMissing,
    paidMicros: p?.paidMicros ?? 0,
    charges: p?.charges ?? 0,
    lastPaidAt: p?.lastPaidAt ?? null,
    subscription: s ? { planId: s.planId, status: s.status, priceMicros: s.priceMicros, interval: s.interval, startedAt: s.startedAt, renewsAt: s.renewsAt } : null,
    payments: (list.data ?? []).map((r) => ({ id: r.id as string, amountMicros: num(r.amount_micros), kind: r.kind === "refund" ? "refund" : "charge", source: r.source as string, createdAt: r.created_at as string })),
  };
}

export type UserBilling = UserDetailPayload["billing"];
