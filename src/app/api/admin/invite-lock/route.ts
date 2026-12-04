import { adminRoute } from "@/lib/admin/route";
import { loadInviteLock } from "@/lib/growth/invite-lock-store";

// GET /api/admin/invite-lock: whether new accounts need a personal invite
// (docs/accounts.md 3.1.5), read fresh, with when it last changed. For the
// switch on /admin/custom and /admin/launch, and the terminal's lock.
// Without the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return adminRoute("invite-lock", loadInviteLock);
}
