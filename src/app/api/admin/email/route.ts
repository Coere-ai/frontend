import { loadEmail } from "@/lib/admin/email";
import { clampDays } from "@/lib/admin/http";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/email?days: the email log over the last 1 to 90 days, and how the site sends email.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const days = clampDays(new URL(req.url).searchParams.get("days"), 30, 90);
  return adminRoute("email", () => loadEmail(days));
}
