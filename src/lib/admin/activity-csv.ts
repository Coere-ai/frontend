/**
 * The Statistics page's Download CSV: the product's aggregates only, never a
 * row per person. Three tables, each its own file: the range's days, the
 * range by direction, feature and AI, and the peak times grid. Every field
 * goes through csvField, so nothing a spreadsheet would run as a formula
 * reaches one. Money is in dollars with six places, as micro dollars are
 * whole. Pure.
 */

import type { ActivityDay, BreakdownRow, PeakCell, RangeKey } from "./activity";
import { aiName } from "./activity";
import { toCsv } from "./csv";

export const CSV_TABLES = ["days", "breakdown", "peak"] as const;
export type CsvTable = (typeof CSV_TABLES)[number];

export const readCsvTable = (raw: string | null | undefined): CsvTable | null => ((CSV_TABLES as readonly string[]).includes(raw ?? "") ? (raw as CsvTable) : null);

/** The file name, fixed by the table and range, never taken from a request as given. */
export const activityCsvName = (table: CsvTable, range: RangeKey, tz: string): string =>
  `coere-activity-${table}-${range}${table === "peak" ? `-${tz === "UTC" ? "utc" : "local"}` : ""}.csv`;

const usd = (micros: number) => (micros / 1_000_000).toFixed(6);

export function daysCsv(days: readonly ActivityDay[]): string {
  return toCsv(
    ["day_utc", "chats_saved", "memory_sent", "tokens_moved", "tokens_saved", "feature_uses", "active_accounts", "confirmed_sign_ups", "ai_calls", "ai_tokens", "ai_spend_usd"],
    days.map((d) => [d.date, d.chatsSaved, d.memorySent, d.tokensSent, d.tokensSaved, d.uses, d.activeAccounts, d.signUps, d.aiRequests, d.aiTokens, usd(d.aiCostMicros)]),
  );
}

const DIRECTION: Record<BreakdownRow["direction"], string> = { in: "saved into Coere", out: "sent into a chat", "": "other" };

export function breakdownCsv(rows: readonly BreakdownRow[], from: string, to: string): string {
  return toCsv(
    ["from_utc", "to_utc", "direction", "feature", "ai", "uses", "tokens_moved", "tokens_saved"],
    rows.map((r) => [from, to, DIRECTION[r.direction], r.kind, r.direction ? aiName(r.ai) : "", r.uses, r.tokensSent, r.tokensSaved]),
  );
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function peakCsv(cells: readonly PeakCell[], tz: string): string {
  return toCsv(
    ["time_zone", "day", "hour", "hours_in_range", "chats_saved", "memory_sent", "tokens_moved", "feature_uses", "active_accounts", "ai_calls", "ai_tokens"],
    cells.map((c) => [tz, DAYS[c.dow] ?? "", c.hour, c.hours, c.chatsSaved, c.memorySent, c.tokensSent, c.uses, c.activeAccounts, c.aiRequests, c.aiTokens]),
  );
}
