import { loadGrowth } from "@/lib/admin/growth";
import { cohortsCsv, growthCsvName, readGrowthCsvTable, seriesCsv, sourcesCsv, weeklyCsv } from "@/lib/admin/growth-csv";
import { readCohortWeeks, readGrowthRange } from "@/lib/admin/growth-range";
import { download, json } from "@/lib/admin/http";
import { loadRetention } from "@/lib/admin/retention";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/growth/csv?range=30d&table=series|sources|cohorts|weekly:
// one of the Growth or Retention aggregates as a file to save. Never a row
// per person. Without the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NOT_YET = "The growth data needs migration 20261210000000_growth.";

export async function GET(req: Request): Promise<Response> {
  return adminRoute("growth/csv", async () => {
    const q = new URL(req.url).searchParams;
    const table = readGrowthCsvTable(q.get("table"));
    if (!table) return json(400, { error: "Unknown table." });
    const range = readGrowthRange(q.get("range"));
    if (table === "series" || table === "sources") {
      const g = await loadGrowth(range);
      if (g.needsMigration) return json(409, { error: NOT_YET });
      return download(table === "series" ? seriesCsv(g.series) : sourcesCsv(g.sources), growthCsvName(table, range), "text/csv");
    }
    const r = await loadRetention(range, readCohortWeeks(q.get("weeks")));
    if (r.needsMigration) return json(409, { error: NOT_YET });
    return download(table === "cohorts" ? cohortsCsv(r.cohorts) : weeklyCsv(r.weekly), growthCsvName(table, range), "text/csv");
  });
}
