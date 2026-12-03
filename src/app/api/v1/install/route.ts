import { parseInstallPing } from "@/lib/growth/install-ping";
import { addressOf } from "@/lib/security/address";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { readJson } from "@/lib/v1/body";
import { isMissingFunction } from "@/lib/v1/events";
import { noContent, problem } from "@/lib/v1/http";

// POST /api/v1/install (docs/accounts.md 8.13)
//
// The extension's one anonymous install ping: a random install id, its
// version and the browser's language. No token, no cookie, no CORS headers
// (the extension holds the site as a host). It stores no address and no
// user agent, and logs no install id. Anyone can post made up ids; that
// inflates the installs reported and opens nothing, since the sign up gate
// is a funnel and not a security boundary. The limit and the id's time
// window bound it.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const hit = await hitLimit("install.ip", ipSubject(addressOf(req.headers)));
  if (!hit.allowed) return problem("rate_limited", hit.retryAfterSeconds);
  const body = await readJson(req, 1024);
  if (!body.ok) return problem(body.reason);
  const ping = parseInstallPing(body.value, Date.now());
  if (!ping) return problem("bad_request");
  if (!supabaseConfigured()) return problem("unavailable");
  try {
    const { error } = await supabase().rpc("growth_install_ping", {
      p_install: ping.installId,
      p_version: ping.version,
      p_lang: ping.lang,
      p_reason: ping.reason,
    });
    if (error) {
      if (!isMissingFunction(error)) console.error("growth_install_ping failed", error.code);
      return problem("unavailable");
    }
  } catch {
    console.error("growth_install_ping failed");
    return problem("unavailable");
  }
  return noContent();
}
