import { buildDays } from "@/lib/admin/build-rows";
import { loadBuilds } from "@/lib/admin/builds";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/builds?days=7|30|90: thin v4's memory builds started in the range, with the tab's
// tiles, for the Dev page's Builds tab. Counts, states and classes only. Without the admin session
// this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const days = buildDays(new URL(req.url).searchParams.get("days"));
  return adminRoute("builds", () => loadBuilds(days));
}
