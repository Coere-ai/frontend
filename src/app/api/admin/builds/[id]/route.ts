import { isRunId } from "@/lib/admin/build-rows";
import { loadBuildRun } from "@/lib/admin/builds";
import { notFound } from "@/lib/admin/http";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/builds/<run id>: one build's steps in order and its events grouped by job kind,
// stage, class and stop reason, for a line the Builds tab opens. Never chat or model text. Without
// the admin session, or for an id that is not one, this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params;
  return adminRoute("builds/run", async () => (isRunId(id) ? loadBuildRun(id.toLowerCase()) : notFound()));
}
