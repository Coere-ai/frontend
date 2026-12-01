import "server-only";

import { supabase } from "@/lib/supabase";

import { CEILING_KEY, ceilingOf, LIMIT_COLUMNS, LIMIT_KINDS, type LimitKind } from "./limit-input";
import type { CeilingState, LimitsPayload } from "./types";
import { readPlans } from "./users";

/**
 * /admin/limits: each plan's four spend limits, which apply to every account
 * on it without its own, how many accounts have their own value for each,
 * how many have used their free first build, and the monthly spend
 * ceiling with how many accounts reached it this month. Counts only, read
 * with head requests, so no account row leaves the database.
 */
export async function loadLimits(): Promise<LimitsPayload> {
  const db = supabase();
  const count = async (build: (q: ReturnType<typeof head>) => ReturnType<typeof head>) => {
    const { count: n, error } = await build(head());
    if (error) throw new Error(`profiles count failed: ${error.code}`);
    return n ?? 0;
  };
  const head = () => db.from("profiles").select("id", { count: "exact", head: true });

  const [ceiling, plans, accounts, firstBuilds, ...own] = await Promise.all([
    readCeiling(),
    readPlans(),
    count((q) => q),
    count((q) => q.not("first_build_at", "is", null)),
    ...LIMIT_KINDS.map((kind) => count((q) => q.not(LIMIT_COLUMNS[kind], "is", null))),
  ]);
  const overrides = Object.fromEntries(LIMIT_KINDS.map((kind, i) => [kind, own[i] ?? 0])) as Record<LimitKind, number>;
  return { plans, accounts, firstBuildsUsed: firstBuilds, overrides, ceiling };
}

/** This UTC month's first day, as usage_monthly keys it. */
const thisMonth = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);

/** The ceiling as the database reads it, and how many accounts reached it, or most of it, this month. */
async function readCeiling(): Promise<CeilingState> {
  const db = supabase();
  const { data, error } = await db.from("site_settings").select("value").eq("key", CEILING_KEY).maybeSingle();
  if (error) throw new Error(`ceiling read failed: ${error.code}`);
  const { micros, stored } = ceilingOf(data?.value ?? null);
  const atLeast = async (floor: number) => {
    const { count, error: e } = await db.from("usage_monthly").select("user_id", { count: "exact", head: true }).eq("month", thisMonth()).gte("cost_micros", floor);
    if (e) throw new Error(`usage_monthly count failed: ${e.code}`);
    return count ?? 0;
  };
  // A ceiling of nothing: no one has spent "at least nothing" in a way worth counting, so only real spend counts.
  const [reached, near] = await Promise.all([atLeast(Math.max(micros, 1)), atLeast(Math.max(Math.ceil(micros * 0.8), 1))]);
  return { micros, stored, reached, near: Math.max(0, near - reached) };
}
