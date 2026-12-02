import { addressOf } from "@/lib/security/events";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { supabaseConfigured } from "@/lib/supabase";
import { readJson } from "@/lib/v1/body";
import { exchangeCode } from "@/lib/v1/exchange";
import { json, problem } from "@/lib/v1/http";
import { parseTokenRequest } from "@/lib/v1/token-request";

// POST /api/v1/auth/token (docs/accounts.md 4, 8.1)
//
// No bearer: the extension trades a connect code and its PKCE verifier for a
// device token. 20 tries a minute per address, in the shared limiter. Any failure of the trade is
// the same 400 invalid_grant, so a caller cannot tell an unknown code from an
// expired one or a wrong verifier.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  if (!supabaseConfigured()) return problem("unavailable");
  const limit = await hitLimit("token.ip", ipSubject(addressOf(req.headers)));
  if (!limit.allowed) return problem("rate_limited", limit.retryAfterSeconds);

  const body = await readJson(req, 4096);
  const request = body.ok ? parseTokenRequest(body.value) : null;
  if (!request) return problem("invalid_grant");
  try {
    const exchanged = await exchangeCode(request, req.headers);
    return exchanged ? json(exchanged) : problem("invalid_grant");
  } catch {
    return problem("invalid_grant");
  }
}
