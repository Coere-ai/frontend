import "server-only";

import type { NavCount } from "@/admin/nav-sections";
import { supabase } from "@/lib/supabase";

/**
 * The figures beside the sidebar's rows: accounts, organizations and the
 * people on the interest lists. Three head counts, kept for 30 seconds on
 * each server instance so moving between pages does not read them again.
 * Never throws: a count that fails to read is left out, and the sidebar
 * shows the row without it.
 */

const KEEP_MS = 30_000;
let kept: { at: number; counts: Partial<Record<NavCount, number | null>> } | null = null;

async function headCount(table: "profiles" | "organizations" | "developer_waitlist" | "product_interest"): Promise<number | null> {
  try {
    const { count, error } = await supabase().from(table).select("*", { count: "exact", head: true });
    return error || typeof count !== "number" ? null : count;
  } catch {
    return null;
  }
}

export async function readNavCounts(now: number = Date.now()): Promise<Partial<Record<NavCount, number | null>>> {
  if (kept && now - kept.at < KEEP_MS) return kept.counts;
  const [accounts, organizations, developers, interest] = await Promise.all([
    headCount("profiles"),
    headCount("organizations"),
    headCount("developer_waitlist"),
    headCount("product_interest"),
  ]);
  const counts = {
    accounts,
    organizations,
    interested: developers === null || interest === null ? null : developers + interest,
  };
  kept = { at: now, counts };
  return counts;
}
