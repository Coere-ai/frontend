import { isUuid, notFound } from "@/lib/admin/http";
import { adminRoute } from "@/lib/admin/route";
import { campaignTotals, MigrationMissing, NEEDS_MIGRATION } from "@/lib/email/campaign/server";

// GET /api/admin/email/campaigns/<id>: one campaign's progress and totals,
// which the Send tab reads between chunks (docs/admin.md, Emails).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: RouteContext<"/api/admin/email/campaigns/[id]">): Promise<Response> {
  const { id } = await ctx.params;
  return adminRoute("email/campaigns/id", async () => {
    if (!isUuid(id)) return notFound();
    try {
      const [one] = await campaignTotals(id, 1);
      return one ?? notFound();
    } catch (e) {
      if (e instanceof MigrationMissing) return { needsMigration: true, error: NEEDS_MIGRATION };
      throw e;
    }
  });
}
