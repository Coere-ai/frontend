import { loadSchemaPayload } from "@/lib/admin/db/schema-read";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/database/schema: every exposed table with its columns, keys,
// links, figures and what the table browser may do with it.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return adminRoute("database/schema", loadSchemaPayload);
}
