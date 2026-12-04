import { adminRoute } from "@/lib/admin/route";
import { builtInTemplates } from "@/lib/email/campaign/built-in";
import { listTemplates, MigrationMissing } from "@/lib/email/campaign/server";

// GET /api/admin/email/templates: the admin's templates, newest change
// first, each without its HTML, and the emails the site sends on its own,
// read only (docs/admin.md, Emails).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return adminRoute("email/templates", async () => {
    const builtIn = builtInTemplates().map(({ id, name, subject, line }) => ({ id, name, subject, line }));
    try {
      const rows = await listTemplates();
      return { needsMigration: false, templates: rows.map(({ id, name, subject, preheader, updatedAt, createdAt }) => ({ id, name, subject, preheader, updatedAt, createdAt })), builtIn };
    } catch (e) {
      if (e instanceof MigrationMissing) return { needsMigration: true, templates: [], builtIn };
      throw e;
    }
  });
}
