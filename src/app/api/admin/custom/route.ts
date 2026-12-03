import { loadInvites } from "@/lib/admin/invites";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/custom: every invite with its status, opens and who used
// it, for /admin/custom. Without the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return adminRoute("custom", () => loadInvites());
}
