import { authSecret } from "@/lib/auth/secret";
import { unsubscribeGet, unsubscribePost, type UnsubscribeDeps } from "@/lib/email/campaign/unsubscribe-route";
import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { supabase, supabaseConfigured } from "@/lib/supabase";

// GET and POST /api/email/unsubscribe?t=<token> (docs/admin.md, Emails)
//
// The unsubscribe link in every campaign email. GET shows a page with a
// Confirm unsubscribe button and records nothing, so a mail scanner that
// opens every link unsubscribes nobody. POST records it: the page's button,
// or a mail app's one click from the List-Unsubscribe header (RFC 8058),
// which gets a plain 200. Either way the address never gets campaign mail
// again; sign in codes and account email still go. The token is signed by
// the server and checked in constant time (unsubscribe.ts). The handlers
// are in src/lib/email/campaign/unsubscribe-route.ts.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const deps: UnsubscribeDeps = {
  secret: () => (supabaseConfigured() ? authSecret() : null),
  allowed: async (req) => (await hitLimit("email_unsubscribe.ip", ipSubject(addressOf(req.headers)))).allowed,
  async store(email, campaignId) {
    const { data, error } = await supabase().rpc("email_unsubscribe", { p_email: email, p_campaign: campaignId });
    if (error) {
      console.error("unsubscribe not stored", error.code);
      throw new Error("not stored");
    }
    return data === true;
  },
  async log(campaignId) {
    await logSecurityEvent("email_unsubscribed", { route: "/api/email/unsubscribe", reason: campaignId ? `Campaign ${campaignId}` : "Campaign email" });
  },
};

export async function GET(req: Request): Promise<Response> {
  return unsubscribeGet(req, deps);
}

export async function POST(req: Request): Promise<Response> {
  return unsubscribePost(req, deps);
}
