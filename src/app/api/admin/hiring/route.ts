import { loadHiring } from "@/lib/admin/requests";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/hiring: every job application, newest 500, with the counts by role and status, for /admin/hiring.
// Without the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return adminRoute("hiring", () => loadHiring());
}
