import { loadFolders } from "@/lib/admin/database";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/database/folders: the memory bucket's largest folders. It
// groups every object, so the page reads it on open and on refresh, not on
// its minute poll.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return adminRoute("database/folders", loadFolders);
}
