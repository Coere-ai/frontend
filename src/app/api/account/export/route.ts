import { exportResponse, type ExportDb } from "@/lib/account/export";
import { getUser } from "@/lib/auth/user";
import { accountLimiter } from "@/lib/security/limit";
import { supabase, supabaseConfigured } from "@/lib/supabase";

// GET /api/account/export (docs/accounts.md 7)
//
// Download my data on /account: one JSON file of every row coere.ai keeps
// for the signed in person (src/lib/account/export.ts). The web session
// only, never a device token. Five an hour per account, in the shared limiter. The body streams a
// page of rows at a time, so a long history is not held to the host's
// 4.5 MB limit on a buffered answer. maxDuration is what bounds it.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(): Promise<Response> {
  if (!supabaseConfigured()) return Response.json({ error: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
  return exportResponse({ user: getUser, db: () => supabase() as unknown as ExportDb, limiter: accountLimiter("export.user") });
}
