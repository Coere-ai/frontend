import { loadRows } from "@/lib/admin/db/rows-read";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/database/rows?table=&page=&sort=&dir=&col=&op=&val=: one
// page of 50 rows, hidden columns never read and emails masked.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return adminRoute("database/rows", () => loadRows(req));
}
