import { isUuid, notFound } from "@/lib/admin/http";
import { adminRoute } from "@/lib/admin/route";
import { builtInTemplates } from "@/lib/email/campaign/built-in";
import { getTemplate, MigrationMissing, NEEDS_MIGRATION } from "@/lib/email/campaign/server";

// GET /api/admin/email/templates/<id>: one template whole, for the editor,
// or a built in one (an id such as builtin-sign_in_code), read only.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: RouteContext<"/api/admin/email/templates/[id]">): Promise<Response> {
  const { id } = await ctx.params;
  return adminRoute("email/templates/id", async () => {
    const builtIn = builtInTemplates().find((t) => t.id === id);
    if (builtIn) return { ...builtIn, readOnly: true };
    if (!isUuid(id)) return notFound();
    try {
      const t = await getTemplate(id);
      return t ? { ...t, readOnly: false } : notFound();
    } catch (e) {
      if (e instanceof MigrationMissing) return { needsMigration: true, error: NEEDS_MIGRATION };
      throw e;
    }
  });
}
