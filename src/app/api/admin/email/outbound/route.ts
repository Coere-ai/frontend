import { adminRoute } from "@/lib/admin/route";
import { readOutboundQuery } from "@/lib/email/campaign/outbound";
import { loadOutbound } from "@/lib/email/campaign/outbound-load";

// GET /api/admin/email/outbound?kind&status&campaign&q&page&days: one page
// of every email the site sent, codes and campaigns, with each status and
// its time, and the newest campaigns with their totals (docs/admin.md, Emails).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const query = readOutboundQuery(new URL(req.url).searchParams);
  return adminRoute("email/outbound", () => loadOutbound(query));
}
