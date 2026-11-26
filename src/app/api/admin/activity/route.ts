import { readRange, readZone } from "@/lib/admin/activity";
import { adminRoute } from "@/lib/admin/route";
import { loadActivity } from "@/lib/admin/statistics";

// GET /api/admin/activity?range=7d|30d|90d|12m&tz=<zone>: the Statistics
// page's tiles, year graph, peak times and breakdowns, from the activity
// rollups. Without the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return adminRoute("activity", async () => {
    const url = new URL(req.url);
    return loadActivity(readRange(url.searchParams.get("range")), readZone(url.searchParams.get("tz")));
  });
}
