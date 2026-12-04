import { lookupAccounts } from "@/lib/admin/lookup";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/lookup?q=<email, name, username, id or address>: up to 20
// accounts with their plan, dates, devices, block state and last address,
// and the address's own block state when q is one. For the quick security
// panel and the terminal. Without the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return adminRoute("lookup", () => lookupAccounts(new URL(req.url).searchParams.get("q")));
}
