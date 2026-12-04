import { loadDevErrors } from "@/lib/admin/dev-errors";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/dev: today's browser errors and warnings, the newest groups with their details and the
// newest events, for /admin/dev. Without the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return adminRoute("dev", () => loadDevErrors());
}
