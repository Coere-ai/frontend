import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Resend's delivery events, signed the Svix way: the body is signed with
 * HMAC-SHA256 over "<svix-id>.<svix-timestamp>.<body>" with the webhook's
 * secret (the part after "whsec_", base64), and svix-signature holds one or
 * more "v1,<base64>" values. An event older or newer than 5 minutes is
 * refused, so a captured one cannot be sent again later.
 */

export const TOLERANCE_SECONDS = 5 * 60;

export interface SvixHeaders {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
}

function secretBytes(secret: string): Buffer | null {
  const raw = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  const bytes = Buffer.from(raw, "base64");
  return bytes.length >= 16 ? bytes : null;
}

export function verifyWebhook(secret: string, h: SvixHeaders, body: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  if (!h.id || !h.timestamp || !h.signature) return false;
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(h.id) || !/^\d{1,12}$/.test(h.timestamp)) return false;
  if (Math.abs(nowSeconds - Number(h.timestamp)) > TOLERANCE_SECONDS) return false;
  const key = secretBytes(secret);
  if (!key) return false;
  const want = createHmac("sha256", key).update(`${h.id}.${h.timestamp}.${body}`).digest();
  let ok = false;
  for (const part of h.signature.split(" ").slice(0, 10)) {
    const [version, value] = part.split(",");
    if (version !== "v1" || !value) continue;
    const got = Buffer.from(value, "base64");
    // Every candidate is compared, so the time taken does not say which one matched.
    if (got.length === want.length && timingSafeEqual(got, want)) ok = true;
  }
  return ok;
}

export type DeliveryStatus = "sent" | "delayed" | "delivered" | "opened" | "clicked" | "bounced" | "complained" | "failed";

const STATUS: Record<string, DeliveryStatus> = {
  "email.sent": "sent",
  "email.delivery_delayed": "delayed",
  "email.delivered": "delivered",
  "email.opened": "opened",
  "email.clicked": "clicked",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
};

export interface DeliveryEvent {
  providerId: string;
  status: DeliveryStatus;
  /** A short plain line for a bounce or failure, or null. */
  detail: string | null;
  /**
   * A bounce Resend calls Permanent: the address does not take mail, so it
   * gets no campaign mail again. A Transient one (a full mailbox) may pass.
   */
  hardBounce: boolean;
}

/**
 * The event's message id and status, or null for an event Coere does not
 * track or a malformed body. Opens and clicks are tracked once Resend's open
 * and click tracking is on for the domain (docs/launch.md 3); an open is
 * approximate, since Apple Mail opens every image for privacy and other
 * apps block images. A click's address is never stored.
 */
export function readDeliveryEvent(body: unknown): DeliveryEvent | null {
  if (typeof body !== "object" || body === null) return null;
  const { type, data } = body as { type?: unknown; data?: unknown };
  if (typeof type !== "string" || !Object.hasOwn(STATUS, type)) return null;
  if (typeof data !== "object" || data === null) return null;
  const d = data as { email_id?: unknown; bounce?: { message?: unknown; type?: unknown }; failed?: { reason?: unknown } };
  if (typeof d.email_id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(d.email_id)) return null;
  const raw = d.bounce?.message ?? d.bounce?.type ?? d.failed?.reason ?? null;
  // Printable characters only, and short: the reason is shown on the admin page.
  const detail = typeof raw === "string" ? raw.replace(/[^\x20-\x7e]/g, " ").trim().slice(0, 200) || null : null;
  const bounceType = typeof d.bounce?.type === "string" ? d.bounce.type : "";
  return { providerId: d.email_id, status: STATUS[type], detail, hardBounce: STATUS[type] === "bounced" && /^permanent$/i.test(bounceType) };
}
