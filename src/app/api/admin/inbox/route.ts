import { loadInbox } from "@/lib/admin/requests";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/inbox: every contact request, newest 500, with the counts by status, for /admin/inbox.
// Without the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return adminRoute("inbox", () => loadInbox());
}
