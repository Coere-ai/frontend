import { authSecret } from "@/lib/auth/secret";
import { readUnsubscribeToken } from "@/lib/email/campaign/unsubscribe";
import { unsubscribePage } from "@/lib/email/campaign/unsubscribe-page";
import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { supabase, supabaseConfigured } from "@/lib/supabase";

// GET and POST /api/email/unsubscribe?t=<token> (docs/admin.md, Emails)
//
// The one click unsubscribe link in every campaign email. The token is the
// address and the campaign, signed by the server (unsubscribe.ts), so only
// someone who got the email can use it. GET is the link a person presses:
// it records the unsubscribe and shows a small page saying so. POST is the
// one click a mail app sends from the List-Unsubscribe header (RFC 8058),
// and answers a plain 200. Either way the address never gets campaign mail
// again; sign in codes and account email still go. A token that is not
// Coere's gets the same page saying the link did not work, and changes
// nothing.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow, noarchive", "referrer-policy": "no-referrer" };

type Outcome = "done" | "already" | "bad" | "later";

async function unsubscribe(req: Request): Promise<{ outcome: Outcome; email: string | null }> {
  const secret = authSecret();
  if (!secret || !supabaseConfigured()) return { outcome: "later", email: null };
  if (!(await hitLimit("email_unsubscribe.ip", ipSubject(addressOf(req.headers)))).allowed) return { outcome: "later", email: null };
  const token = new URL(req.url).searchParams.get("t");
  const read = readUnsubscribeToken(secret, token);
  if (!read) return { outcome: "bad", email: null };
  const { data, error } = await supabase().rpc("email_unsubscribe", { p_email: read.email, p_campaign: read.campaignId });
  if (error) {
    console.error("unsubscribe not stored", error.code);
    return { outcome: "later", email: read.email };
  }
  if (data === true) await logSecurityEvent("email_unsubscribed", { route: "/api/email/unsubscribe", reason: read.campaignId ? `Campaign ${read.campaignId}` : "Campaign email" });
  return { outcome: data === true ? "done" : "already", email: read.email };
}

export async function GET(req: Request): Promise<Response> {
  const { outcome, email } = await unsubscribe(req);
  return new Response(unsubscribePage(outcome, email), {
    status: outcome === "bad" ? 400 : outcome === "later" ? 503 : 200,
    headers: { ...HEADERS, "content-type": "text/html; charset=utf-8" },
  });
}

export async function POST(req: Request): Promise<Response> {
  const { outcome } = await unsubscribe(req);
  const status = outcome === "bad" ? 400 : outcome === "later" ? 503 : 200;
  return new Response(status === 200 ? "Unsubscribed" : "Not changed", { status, headers: { ...HEADERS, "content-type": "text/plain; charset=utf-8" } });
}
