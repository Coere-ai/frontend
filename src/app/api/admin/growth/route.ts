import { loadGrowth } from "@/lib/admin/growth";
import { readGrowthRange } from "@/lib/admin/growth-range";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/growth?range=7d|30d|90d|12m|all: the Growth page's figures,
// each aggregated in the database (docs/accounts.md 17). Without the admin
// session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return adminRoute("growth", () => loadGrowth(readGrowthRange(new URL(req.url).searchParams.get("range"))));
}
