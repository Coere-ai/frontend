import { createHash, randomBytes } from "node:crypto";

/**
 * The frame sign in (coere-v2 docs/design/v4-thin.md 3.3). The extension's
 * frame shell gets a ticket with the device token (`POST /app/ticket`), puts
 * it in the frame address's fragment, and the page trades it once for the
 * `coere_app` cookie (`POST /app/session`). A ticket is 128 random bits,
 * good once for 60 seconds; the cookie is 256 random bits for 12 hours,
 * HttpOnly, Secure, SameSite=None and Partitioned, so it lives only in the
 * extension page's own partition and is sent only there. The database keeps
 * each as its SHA-256 (app_tickets, app_sessions in migration 17), never
 * the value. Revoking the device ends both.
 *
 * Pure apart from the random bytes.
 */

export const APP_COOKIE = "coere_app";
export const APP_SESSION_SECONDS = 12 * 60 * 60;
export const TICKET = /^[A-Za-z0-9_-]{22}$/;
export const SESSION_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** A new ticket: 16 random bytes, 22 base64url characters. */
export const newTicket = (): string => randomBytes(16).toString("base64url");

/** A new session cookie value: 32 random bytes, 43 base64url characters. */
export const newSessionToken = (): string => randomBytes(32).toString("base64url");

/** What the database keeps of a ticket or a cookie. */
export const secretSha = (value: string): string => createHash("sha256").update(value, "utf8").digest("hex");

/** The Set-Cookie value for a new frame session. */
export function appCookie(token: string, maxAgeSeconds: number = APP_SESSION_SECONDS): string {
  return `${APP_COOKIE}=${token}; Path=/; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}; HttpOnly; Secure; SameSite=None; Partitioned`;
}

/** The `coere_app` cookie's value from a Cookie header, when it has the shape of one. */
export function readAppCookie(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const at = part.indexOf("=");
    if (at < 0) continue;
    if (part.slice(0, at).trim() !== APP_COOKIE) continue;
    const value = part.slice(at + 1).trim();
    return SESSION_TOKEN.test(value) ? value : null;
  }
  return null;
}

/** The ticket of a `POST /app/session` body (`{ ticket }` and nothing else), or null. */
export function readTicketBody(bytes: Uint8Array): string | null {
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
    const keys = Object.keys(v);
    const ticket = (v as { ticket?: unknown }).ticket;
    return keys.length === 1 && typeof ticket === "string" && TICKET.test(ticket) ? ticket : null;
  } catch {
    return null;
  }
}
