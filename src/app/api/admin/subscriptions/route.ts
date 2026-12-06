import { adminRoute } from "@/lib/admin/route";
import { loadSubscriptions } from "@/lib/admin/subscriptions";

// GET /api/admin/subscriptions: every plan with its price and accounts, the
// accounts that used AI this month with their share of the monthly limit,
// cost and what they paid, the newest payments and money in by day.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return adminRoute("subscriptions", () => loadSubscriptions());
}
