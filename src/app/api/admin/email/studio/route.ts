import { adminRoute } from "@/lib/admin/route";
import { loadStudio } from "@/lib/email/campaign/studio";

// GET /api/admin/email/studio: what the Templates and Send tabs need from
// the server: the sender, whether sending and unsubscribe links work, the
// postal address, the plans for the audience picker, and whether the
// campaign migration has run (docs/admin.md, Emails).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return adminRoute("email/studio", () => loadStudio());
}
