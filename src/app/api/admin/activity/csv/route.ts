import { readRange, readZone } from "@/lib/admin/activity";
import { activityCsvName, breakdownCsv, daysCsv, peakCsv, readCsvTable } from "@/lib/admin/activity-csv";
import { download, json } from "@/lib/admin/http";
import { adminRoute } from "@/lib/admin/route";
import { loadActivity, loadActivityDays } from "@/lib/admin/statistics";

// GET /api/admin/activity/csv?table=days|breakdown|peak&range&tz: one of
// the Statistics page's aggregates as a file to save. Never a row per
// person. Without the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_YET = "The activity data needs migration 20261126100000_activity.";

export async function GET(req: Request): Promise<Response> {
  return adminRoute("activity/csv", async () => {
    const url = new URL(req.url);
    const table = readCsvTable(url.searchParams.get("table"));
    if (!table) return json(400, { error: "Unknown table." });
    const range = readRange(url.searchParams.get("range"));
    const tz = readZone(url.searchParams.get("tz"));
    if (table === "days") {
      const d = await loadActivityDays(range);
      if (!d) return json(409, { error: NOT_YET });
      return download(daysCsv(d.days), activityCsvName(table, range, tz), "text/csv");
    }
    const a = await loadActivity(range, tz);
    if (!a.ready) return json(409, { error: NOT_YET });
    const body = table === "breakdown" ? breakdownCsv(a.breakdown, a.range.from, a.range.to) : peakCsv(a.peak, a.tz);
    return download(body, activityCsvName(table, range, a.tz), "text/csv");
  });
}
