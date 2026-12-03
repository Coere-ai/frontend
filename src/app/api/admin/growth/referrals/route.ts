import { loadReferrals } from "@/lib/admin/growth";
import { readReferralStatus } from "@/lib/admin/growth-rows";
import { adminRoute } from "@/lib/admin/route";

// GET /api/admin/growth/referrals?status=&before=: the referral list, newest
// first, 50 a page. Without the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return adminRoute("growth/referrals", () => {
    const q = new URL(req.url).searchParams;
    const before = Number(q.get("before"));
    return loadReferrals(readReferralStatus(q.get("status")), Number.isSafeInteger(before) && before > 0 ? before : null);
  });
}
