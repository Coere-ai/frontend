import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The spam guards the public request forms share, short of the rate limit
 * (docs/security.md 13). Pure apart from the secret it is handed, so the
 * tests pin each one.
 *
 * - A honeypot field no person sees. A value in it is answered as if sent,
 *   and nothing is stored, so a bot learns nothing.
 * - A minimum fill time. When the form opens it asks the server for a token:
 *   the time, signed with the server's secret. A send under 3 seconds after
 *   it, or with no token, a forged one or one over 6 hours old, is refused
 *   with a line asking to try again. A bot must ask for a token and wait.
 */

export const MIN_FILL_MS = 3_000;
export const MAX_FORM_AGE_MS = 6 * 3_600_000;

const sign = (at: string, secret: string) => createHmac("sha256", `${secret}:request-forms`).update(at).digest("base64url").slice(0, 22);

/** A token for a form opened at `now`. */
export function makeFormToken(now: number, secret: string): string {
  const at = Math.floor(now).toString(36);
  return `${at}.${sign(at, secret)}`;
}

export type TokenCheck = "ok" | "fast" | "stale";

/** "ok", "fast" (under the minimum time) or "stale" (missing, forged, from the future or too old). */
export function checkFormToken(raw: unknown, now: number, secret: string): TokenCheck {
  if (typeof raw !== "string" || raw.length > 64) return "stale";
  const m = /^([0-9a-z]{1,12})\.([A-Za-z0-9_-]{22})$/.exec(raw);
  if (!m) return "stale";
  const want = Buffer.from(sign(m[1]!, secret));
  const got = Buffer.from(m[2]!);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return "stale";
  const age = now - parseInt(m[1]!, 36);
  if (age < 0 || age > MAX_FORM_AGE_MS) return "stale";
  return age < MIN_FILL_MS ? "fast" : "ok";
}

/** True when the hidden field holds anything at all. */
export function honeypotFilled(raw: unknown): boolean {
  return typeof raw === "string" ? raw.length > 0 : raw !== null && raw !== undefined;
}
