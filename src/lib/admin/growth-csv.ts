/**
 * The Growth and Retention pages' Download CSV: aggregates only, never a
 * row per person. Money in dollars with six places. Pure.
 */

import { toCsv } from "./csv";
import type { GrowthRange } from "./growth-range";
import type { GrowthPoint, SourceRow } from "./growth-rows";
import type { Cohort, RetentionWeek } from "./retention-rows";

export const GROWTH_CSV_TABLES = ["series", "sources", "cohorts", "weekly"] as const;
export type GrowthCsvTable = (typeof GROWTH_CSV_TABLES)[number];

export const readGrowthCsvTable = (raw: string | null | undefined): GrowthCsvTable | null =>
  (GROWTH_CSV_TABLES as readonly string[]).includes(raw ?? "") ? (raw as GrowthCsvTable) : null;

/** The file name, fixed by the table and range, never taken from a request as given. */
export const growthCsvName = (table: GrowthCsvTable, range: GrowthRange): string => `coere-${table === "cohorts" || table === "weekly" ? "retention" : "growth"}-${table}-${range}.csv`;

const usd = (micros: number) => (micros / 1_000_000).toFixed(6);

export function seriesCsv(rows: readonly GrowthPoint[]): string {
  return toCsv(
    ["bucket_utc", "new_users", "deleted", "users_total", "signups_invite", "signups_referral", "signups_organic", "installs_reported", "uninstalls", "dau", "wau", "mau", "seen", "chats_saved", "memories_built", "context_imports", "transfers", "ai_tokens", "ai_spend_usd", "tokens_saved", "original_tokens", "time_saved_seconds", "credit_usd"],
    rows.map((r) => [r.bucket, r.newUsers, r.deleted, r.usersTotal, r.signupsInvite, r.signupsReferral, r.signupsOrganic, r.installs, r.uninstalls, r.dau, r.wau, r.mau, r.seen, r.chatsSaved, r.memoriesBuilt, r.contextImports, r.transfers, r.aiTokens, usd(r.aiCostMicros), r.tokensSaved, r.originalTokens, r.timeSavedSeconds, usd(r.creditMicros)]),
  );
}

export function sourcesCsv(rows: readonly SourceRow[]): string {
  return toCsv(["source", "utm_source", "signups"], rows.map((r) => [r.source, r.utmSource ?? "", r.signups]));
}

export function cohortsCsv(rows: readonly Cohort[]): string {
  const width = Math.max(0, ...rows.map((r) => r.active.length));
  return toCsv(
    ["cohort_monday_utc", "size", ...Array.from({ length: width }, (_, i) => `week_${i}_active`)],
    rows.map((r) => [r.cohort, r.size, ...Array.from({ length: width }, (_, i) => (i < r.active.length ? r.active[i] : null))]),
  );
}

export function weeklyCsv(rows: readonly RetentionWeek[]): string {
  return toCsv(
    ["week_monday_utc", "joins", "deleted", "uninstalled", "went_inactive", "resurrected", "net_accounts", "net_active", "retained_users", "uses_per_retained", "installs_reported", "uninstalls", "installs_alive"],
    rows.map((r) => [r.week, r.joins, r.deleted, r.uninstalled, r.wentInactive, r.resurrected, r.netAccounts, r.netActive, r.retainedUsers, r.usesPerRetained, r.installs, r.uninstalls, r.installsAlive]),
  );
}
