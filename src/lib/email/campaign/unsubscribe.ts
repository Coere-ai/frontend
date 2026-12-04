import { createHmac, timingSafeEqual } from "node:crypto";

import { subKey } from "@/lib/auth/secret";

/**
 * The one click unsubscribe link in every campaign email (docs/admin.md,
 * Emails). The token holds the address and the campaign, signed with a key
 * made from the server secret for this one use, so nobody can unsubscribe
 * an address they did not get mail at, and it never expires: an old email's
 * link still works. It names the address in base64url, so the page can say
 * which address left; it never holds anything else. Pure apart from the
 * secret it is handed.
 */

const LABEL = "email-unsubscribe";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface Unsubscribe {
  email: string;
  campaignId: string | null;
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

function sign(secret: string, body: string): string {
  return createHmac("sha256", subKey(secret, LABEL)).update(body).digest("base64url").slice(0, 32);
}

/** The token for one address and campaign: "<email b64url>.<campaign or 0>.<signature>". */
export function unsubscribeToken(secret: string, email: string, campaignId: string | null): string {
  const body = `${b64(email.trim().toLowerCase())}.${campaignId && UUID.test(campaignId) ? campaignId : "0"}`;
  return `${body}.${sign(secret, body)}`;
}

/** The address and campaign a token names, or null when it is not one Coere signed. */
export function readUnsubscribeToken(secret: string, token: string | null | undefined): Unsubscribe | null {
  if (typeof token !== "string" || token.length > 600) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [mail, campaign, sig] = parts as [string, string, string];
  if (!/^[A-Za-z0-9_-]{4,500}$/.test(mail) || !(campaign === "0" || UUID.test(campaign)) || !/^[A-Za-z0-9_-]{32}$/.test(sig)) return null;
  const want = Buffer.from(sign(secret, `${mail}.${campaign}`));
  const got = Buffer.from(sig);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const email = Buffer.from(mail, "base64url").toString("utf8");
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) || email.length > 254) return null;
  return { email, campaignId: campaign === "0" ? null : campaign };
}

/** The link a person presses, and the address List-Unsubscribe names for one click (RFC 8058). */
export function unsubscribeUrl(siteUrl: string, token: string): string {
  return `${siteUrl.replace(/\/$/, "")}/api/email/unsubscribe?t=${encodeURIComponent(token)}`;
}

/** The headers that let a mail app offer Unsubscribe itself, with one click. */
export function listUnsubscribeHeaders(url: string): Record<string, string> {
  return { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
}
