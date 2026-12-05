import { createAttemptLimiter } from "@/lib/auth/attempts";
import { claimsUser } from "@/lib/auth/claims-user";
import { handleIngest, type Source, type StoredRow } from "@/lib/dev-errors/ingest";
import { addressOf } from "@/lib/security/address";
import { logSecurityEventAfter } from "@/lib/security/events";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { securityOnce } from "@/lib/security/once";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { accountsConfigured, sessionClient } from "@/lib/supabase/server";
import { authenticateDevice } from "@/lib/v1/device-auth";
import { isMissingFunction } from "@/lib/v1/events";

// POST /api/dev-errors (docs/security.md 17; docs/admin.md, Dev)
//
// Browser errors, promise rejections and console warnings from coere.ai's
// pages and from Coere's own extension pages, a batch a page load at most
// every few seconds. The page scrubs each one before it sends it; this
// route scrubs it again, drops bots, counts the address in the shared
// limiter (after a cheap filter in this instance's memory), and stores
// what is left with the account when there is one: the site's session
// cookie for a site page, the device token for the extension. Nothing here
// is shown to the person; the admin Dev page reads it. A thin v4 report
// that it refused a rules document also writes rules_refused.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A first filter before the database: a page sends a few batches a minute at most.
const memory = createAttemptLimiter({ max: 30, windowMs: 60_000 });

async function limited(req: Request): Promise<boolean> {
  const address = addressOf(req.headers);
  if (memory.hit(address ?? "unknown")) return true;
  return !(await hitLimit("dev_error.ip", ipSubject(address))).allowed;
}

/** The account: the session for a site page (checked by its signature), the device token for the extension. */
async function account(req: Request, source: Source): Promise<string | null> {
  if (source === "extension") {
    if (!req.headers.get("authorization")) return null;
    const auth = await authenticateDevice(req);
    return auth.ok ? auth.account.userId : null;
  }
  if (!accountsConfigured() || !/sb-[^=]*-auth-token/.test(req.headers.get("cookie") ?? "")) return null;
  const { data, error } = await (await sessionClient()).auth.getClaims();
  return claimsUser(data, error)?.id ?? null;
}

async function store(rows: StoredRow[]): Promise<boolean> {
  if (!supabaseConfigured()) return false;
  try {
    const { error } = await supabase().rpc("dev_error_record", { p_rows: rows });
    if (!error) return true;
    if (!isMissingFunction(error) || securityOnce.firstIn("dev_error_record:missing", 3_600_000)) console.error("dev_error_record failed", error.code);
    return false;
  } catch {
    console.error("dev_error_record failed");
    return false;
  }
}

/** rules_refused, once an hour per account (or address) and refusal, so a loop writes one row. */
function rulesRefused(reasons: string[], userId: string | null, req: Request): void {
  const who = userId ?? addressOf(req.headers) ?? "unknown";
  for (const reason of reasons) {
    if (!securityOnce.firstIn(`rules_refused:${who}:${reason}`, 3_600_000)) continue;
    logSecurityEventAfter("rules_refused", { userId, headers: req.headers, route: "/api/dev-errors", reason: `Rules refused: ${reason}` });
  }
}

export async function POST(req: Request): Promise<Response> {
  return handleIngest(req, { limited, account, store, rulesRefused });
}
