import { loadRow } from "@/lib/admin/db/rows-read";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/database/row?table=&key=&reveal=: one row whole, by its
// primary key, for the full view and the edit panel. `reveal` names the one
// email column shown plainly.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return adminRoute("database/row", () => loadRow(req));
}
