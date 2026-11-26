import { readRange, readZone } from "@/lib/admin/activity";
import { isUuid, notFound } from "@/lib/admin/http";
import { adminRoute } from "@/lib/admin/route";
import { loadUser } from "@/lib/admin/user-detail";

// GET /api/admin/users/<id>?range&tz: one account's totals, month, memory
// file, devices, and its own activity: a year by day, its peak times in the
// zone asked for and what it moved where over the range.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: RouteContext<"/api/admin/users/[id]">): Promise<Response> {
  const { id } = await ctx.params;
  return adminRoute("users/id", async () => {
    if (!isUuid(id)) return notFound();
    const url = new URL(req.url);
    return (await loadUser(id, readRange(url.searchParams.get("range")), readZone(url.searchParams.get("tz")))) ?? notFound();
  });
}
