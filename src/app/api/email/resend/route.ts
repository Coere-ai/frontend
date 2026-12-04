import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { readBody } from "@/lib/v1/body";
import { readDeliveryEvent, verifyWebhook } from "@/lib/email/webhook";

// POST /api/email/resend (docs/launch.md, Email)
//
// Resend's events: sent, delayed, delivered, opened, clicked, bounced,
// complained, failed. Only a body signed with RESEND_WEBHOOK_SECRET in the
// last 5 minutes is read; anything else is a plain 401 with no detail. Each
// event records its time on the email_log row (email_log_event, migration
// 20261211000000_admin_round), counts opens and clicks, and moves the
// status forward; a hard bounce or a spam report on a campaign email stops
// campaign mail to that address. A bounce or complaint is also a security
// event the Security page shows. Before that migration the delivery events
// still move the status (email_log_status) and opens and clicks are
// answered and dropped. Without the secret the route is off (404), so it
// can never be written to unsigned.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BEFORE_MIGRATION = new Set(["PGRST202", "42883"]);

const plain = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export async function POST(req: Request): Promise<Response> {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret || !supabaseConfigured()) return plain(404, "Not found");
  if (!(await hitLimit("email_webhook.ip", ipSubject(addressOf(req.headers)))).allowed) return plain(429, "Too many requests");

  const body = await readBody(req, 64 * 1024);
  if (!body.ok) return plain(body.reason === "too_large" ? 413 : 400, "Bad request");
  const text = new TextDecoder().decode(body.bytes);
  const signed = verifyWebhook(secret, { id: req.headers.get("svix-id"), timestamp: req.headers.get("svix-timestamp"), signature: req.headers.get("svix-signature") }, text);
  if (!signed) return plain(401, "Unauthorized");

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return plain(400, "Bad request");
  }
  const event = readDeliveryEvent(parsed);
  // An event Coere does not track is still a good delivery: answer 200 so Resend does not retry it.
  if (!event) return plain(200, "ok");

  let { data, error } = await supabase().rpc("email_log_event", { p_provider_id: event.providerId, p_type: event.status, p_detail: event.detail, p_suppress: event.hardBounce });
  if (error && BEFORE_MIGRATION.has(error.code ?? "")) {
    // Before migration 20261211000000_admin_round: delivery events only.
    if (event.status === "opened" || event.status === "clicked") return plain(200, "ok");
    ({ data, error } = await supabase().rpc("email_log_status", { p_provider_id: event.providerId, p_status: event.status, p_error: event.detail }));
  }
  if (error) {
    console.error("email status not stored", error.code);
    return plain(500, "Not stored");
  }
  const row = Array.isArray(data) ? (data[0] as { kind?: string; user_id?: string | null; moved?: boolean } | undefined) : undefined;
  if (row && row.moved !== false && (event.status === "bounced" || event.status === "complained")) {
    await logSecurityEvent("email_bounced", { userId: row.user_id ?? null, route: "/api/email/resend", reason: `${event.status === "bounced" ? "Bounced" : "Marked as spam"}: ${row.kind ?? "email"}` });
  }
  return plain(200, "ok");
}
