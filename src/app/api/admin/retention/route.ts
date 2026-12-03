import { readCohortWeeks, readGrowthRange } from "@/lib/admin/growth-range";
import { loadRetention } from "@/lib/admin/retention";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/retention?range=30d&weeks=8|12|26: the Retention page's
// figures, each aggregated in the database (docs/accounts.md 17). Without
// the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return adminRoute("retention", () => {
    const q = new URL(req.url).searchParams;
    return loadRetention(readGrowthRange(q.get("range")), readCohortWeeks(q.get("weeks")));
  });
}
