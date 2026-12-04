import { loadAccess } from "@/lib/admin/requests";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/access: every access request, newest 500, with the counts by status and each approval's invite, for /admin/access.
// Without the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return adminRoute("access", () => loadAccess());
}
