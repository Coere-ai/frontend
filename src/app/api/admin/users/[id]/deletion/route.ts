import { loadDeletionPreview } from "@/lib/admin/deletion-preview";
import { isUuid, notFound } from "@/lib/admin/http";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/users/<id>/deletion: what deleting the account would
// remove, the word to type to confirm, and whether it would be refused.
// The deletion itself is the deleteAccount server action.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: RouteContext<"/api/admin/users/[id]/deletion">): Promise<Response> {
  const { id } = await ctx.params;
  return adminRoute("users/id/deletion", async () => {
    if (!isUuid(id)) return notFound();
    return (await loadDeletionPreview(id)) ?? notFound();
  });
}
