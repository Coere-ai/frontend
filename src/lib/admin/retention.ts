import "server-only";

import { supabase } from "@/lib/supabase";

import { failed, isMissing, type GrowthDb } from "./growth";
import { growthDates, type GrowthRange } from "./growth-range";
import {
  toCohorts,
  toNotes,
  toReasons,
  toRetentionSummary,
  toRetentionWeeks,
  type Cohort,
  type NoteRow,
  type ReasonRow,
  type RetentionSummary,
  type RetentionWeek,
} from "./retention-rows";

/**
 * /admin/retention's data (docs/accounts.md 17): the readers of migration
 * 20261210000000_growth, all aggregated in the database. Before the
 * migration it answers needsMigration and empty figures.
 */

export interface RetentionPayload {
  range: GrowthRange;
  weeks: number;
  summary: RetentionSummary;
  cohorts: Cohort[];
  weekly: RetentionWeek[];
  reasons: ReasonRow[];
  /** The 20 newest removal notes. No install id, no account. */
  notes: NoteRow[];
  needsMigration: boolean;
}

export async function loadRetention(range: GrowthRange, weeks: number, db: GrowthDb = supabase(), now = Date.now()): Promise<RetentionPayload> {
  const d = growthDates(range, now);
  const args = { p_from: d.from, p_to: d.to };
  const [summary, cohorts, weekly, reasons, notes] = await Promise.all([
    db.rpc("admin_retention_summary", args),
    db.rpc("admin_retention_cohorts", { ...args, p_weeks: weeks }),
    db.rpc("admin_retention_weekly", args),
    db.rpc("admin_retention_reasons", args),
    db.rpc("admin_retention_notes", { p_limit: 20 }),
  ]);
  const answers = { admin_retention_summary: summary, admin_retention_cohorts: cohorts, admin_retention_weekly: weekly, admin_retention_reasons: reasons, admin_retention_notes: notes };
  if (Object.values(answers).some((a) => isMissing(a.error))) {
    return { range, weeks, summary: toRetentionSummary({ from: d.from ?? d.to, to: d.to }), cohorts: [], weekly: [], reasons: [], notes: [], needsMigration: true };
  }
  for (const [fn, a] of Object.entries(answers)) if (a.error) throw failed(fn, a.error);
  return {
    range,
    weeks,
    summary: toRetentionSummary(summary.data),
    cohorts: toCohorts(cohorts.data as Record<string, unknown>[]),
    weekly: toRetentionWeeks(weekly.data as Record<string, unknown>[]),
    reasons: toReasons(reasons.data as Record<string, unknown>[]),
    notes: toNotes(notes.data as Record<string, unknown>[]),
    needsMigration: false,
  };
}
