import { supabase } from "@/lib/supabase";
import { readJson } from "@/lib/v1/body";
import { gate } from "@/lib/v1/gate";
import { noContent, problem } from "@/lib/v1/http";
import { readResetAck } from "@/lib/v1/memory-reset-state";
import { problemFor } from "@/lib/v1/refusals";

// POST /api/v1/account/full-reset (docs/accounts.md 8.12)
//
// The extension says it applied an admin's Reset everything: it wiped its
// saved chats, memory, memory choices and first run for the stamp
// GET /api/v1/account answered as fullResetAt, and opened onboarding. Body
// { appliedAt }, as for Reset memory. The stamp is recorded only when it
// is the account's newest full reset (full_reset_applied, migration
// 20261214000000_full_reset), so the admin page reads "Reset applied" and
// backups go again. Answers 204 whether or not it was the newest, and
// before the migration, so an extension never sends it in a loop. A
// suspended account may send it too: it only records a fact.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MISSING = new Set(["PGRST202", "42883"]);

export async function POST(req: Request): Promise<Response> {
  const g = await gate(req, { metered: false, suspended: "allow" });
  if (!g.ok) return problemFor(g.refusal, g.retryAfter);
  const body = await readJson(req, 1024);
  if (!body.ok) return problem(body.reason);
  const at = readResetAck(body.value);
  if (at === null) return problem("bad_request");
  try {
    const { error } = await supabase().rpc("full_reset_applied", { p_user: g.account.userId, p_at: at });
    if (error && !MISSING.has(error.code ?? "")) return problem("unavailable");
  } catch {
    return problem("unavailable");
  }
  return noContent();
}
