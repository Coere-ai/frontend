import "server-only";

import { readRange } from "@/lib/admin/activity";
import { loadGrowth } from "@/lib/admin/growth";
import type { GrowthRange } from "@/lib/admin/growth-range";
import { loadRetention } from "@/lib/admin/retention";
import { loadActivity, loadStatistics } from "@/lib/admin/statistics";

import { buildReport, scopePages, type ExportScope, type Report } from "./report";

/**
 * Reads what one export needs, with the readers the pages use, and builds
 * the report. Statistics' activity has no all time range, so all time
 * reads its last 12 months (the report says so). Cohorts cover 26 weeks.
 */
export async function loadReport(scope: ExportScope, range: GrowthRange, now = Date.now()): Promise<Report> {
  const pages = scopePages(scope);
  const [growth, retention, statistics, activity] = await Promise.all([
    pages.includes("growth") ? loadGrowth(range) : null,
    pages.includes("retention") ? loadRetention(range, 26) : null,
    pages.includes("statistics") ? loadStatistics() : null,
    pages.includes("statistics") ? loadActivity(readRange(range === "all" ? "12m" : range), "UTC") : null,
  ]);
  return buildReport({ scope, range, generatedAt: new Date(now).toISOString(), growth, retention, statistics, activity });
}
