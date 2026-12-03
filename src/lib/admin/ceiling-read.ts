import "server-only";

import { supabase } from "@/lib/supabase";
import type { Spend } from "@/lib/v1/spend";

import { CEILING_KEY, ceilingInForce } from "./limit-input";

/**
 * The monthly spend ceiling for the operator's pages (docs/accounts.md
 * 8.10): the stored row and whether the database enforces it yet
 * (ceilingInForce in limit-input.ts).
 */
export async function readCeilingInForce(): Promise<ReturnType<typeof ceilingInForce>> {
  const db = supabase();
  const [row, rpc] = await Promise.all([db.from("site_settings").select("value").eq("key", CEILING_KEY).maybeSingle(), db.rpc("spend_ceiling_micros")]);
  if (row.error) throw new Error(`ceiling read failed: ${row.error.code}`);
  return ceilingInForce(row.data?.value ?? null, rpc);
}

/**
 * An account's limits with the ceiling beside them, against `monthMicros`,
 * its whole spend this UTC month (usage_monthly, first build included, as
 * spend_cap_refusal counts it). Unchanged while the ceiling is not enforced.
 */
export function withCeiling(spend: Spend, ceiling: { micros: number; enforced: boolean }, monthMicros: number): Spend {
  return ceiling.enforced ? { ...spend, ceiling: { limitMicros: ceiling.micros, spentMicros: Math.max(0, monthMicros) } } : spend;
}

/**
 * One account's ceiling (account_ceiling_micros, migration 14): the site's,
 * raised by a live free plan that sets a higher one. Null before the
 * migration, when the site's ceiling is the account's.
 */
export async function readAccountCeiling(userId: string): Promise<number | null> {
  const { data, error } = await supabase().rpc("account_ceiling_micros", { p_user: userId });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") return null;
    throw new Error(`account ceiling read failed: ${error.code}`);
  }
  const n = Number(data);
  return Number.isFinite(n) ? n : null;
}
