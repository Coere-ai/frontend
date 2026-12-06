import "server-only";

import { avatarsFor } from "@/lib/account/avatar-read";
import { supabase } from "@/lib/supabase";

import { EMPTY_BUILDS, toBuildRun, toBuildRunDetail, toBuildSummary, type BuildRun, type BuildRunDetail, type BuildsPayload } from "./build-rows";
import { failed, isMissing } from "./growth";

/**
 * The readers behind the Dev page's Builds tab (coere-v2
 * docs/design/v4-thin.md 8.8; docs/admin.md, Dev): admin_build_summary
 * and admin_build_runs for the tiles and the runs started in the range,
 * newest 300 first, and admin_build_run for one run's steps and events
 * grouped by class. Migration 17's section T15d holds the three; the
 * tables are server only and this runs behind adminRoute. Before file 17
 * runs it answers needsMigration. Counts, states, classes and token
 * counts only: never chat, memory or model text.
 */

const RUNS = 300;

export async function loadBuilds(days: number, now = Date.now()): Promise<BuildsPayload> {
  const since = new Date(now - days * 86_400_000).toISOString();
  const db = supabase();
  const [summary, runs] = await Promise.all([db.rpc("admin_build_summary", { p_since: since }), db.rpc("admin_build_runs", { p_since: since, p_limit: RUNS })]);
  if (isMissing(summary.error) || isMissing(runs.error)) return { ...EMPTY_BUILDS, days, needsMigration: true };
  if (summary.error) throw failed("admin_build_summary", summary.error);
  if (runs.error) throw failed("admin_build_runs", runs.error);
  const read = (Array.isArray(runs.data) ? runs.data : []).map(toBuildRun).filter((r): r is BuildRun => r !== null);
  const avatars = await avatarsFor(read.map((r) => r.userId));
  const rows = read.map((r) => ({ ...r, avatarUrl: avatars.get(r.userId) ?? null }));
  return {
    needsMigration: false,
    days,
    summary: toBuildSummary(summary.data),
    runs: rows,
  };
}

export async function loadBuildRun(runId: string): Promise<BuildRunDetail> {
  const { data, error } = await supabase().rpc("admin_build_run", {
    p_run: runId,
  });
  if (isMissing(error)) return { needsMigration: true, steps: [], events: [] };
  if (error) throw failed("admin_build_run", error);
  return toBuildRunDetail(data);
}
