import { json } from "@/lib/admin/http";
import { adminRoute } from "@/lib/admin/route";
import { pastedProblem, readAudience } from "@/lib/email/campaign/audience";
import { MigrationMissing, NEEDS_MIGRATION, previewAudience } from "@/lib/email/campaign/server";
import { readBody } from "@/lib/v1/body";

// POST /api/admin/email/audience {kind, ...}: how many addresses an audience
// holds after the exclusions, why the rest were left out, and a masked
// sample (docs/admin.md, Emails). A POST, since a pasted list can be long;
// it changes nothing.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  return adminRoute("email/audience", async () => {
    const body = await readBody(req, 512 * 1024);
    if (!body.ok) return json(400, { error: "That list is too long. Paste at most 5,000 addresses." });
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder().decode(body.bytes));
    } catch {
      return json(400, { error: "Pick an audience." });
    }
    const pasted = (raw as { kind?: unknown; text?: unknown } | null)?.kind === "pasted" ? (raw as { text?: unknown }).text : null;
    const tooMany = typeof pasted === "string" ? pastedProblem(pasted) : null;
    if (tooMany) return json(400, { error: tooMany });
    const spec = readAudience(raw);
    if (!spec) return json(400, { error: "Pick an audience." });
    try {
      return await previewAudience(spec);
    } catch (e) {
      if (e instanceof MigrationMissing) return json(409, { error: NEEDS_MIGRATION });
      throw e;
    }
  });
}
