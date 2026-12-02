import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

import { configuredCredentials } from "./credentials";
import { authSecret, subKey } from "./secret";

/**
 * The /admin session token, as plain functions.
 *
 * Kept apart from session.ts, which reads the cookie jar, so the proxy can
 * verify the same token without pulling in anything that only works inside a
 * render. Proxy runs on Node in this Next version, so both use node:crypto.
 *
 * The token is `<payload>.<hmac>`: base64url JSON with the issue and expiry
 * times and a random id, signed with HMAC-SHA256. A signed cookie rather than a
 * session table, because there is one operator and one bit of state.
 *
 * The signing key is derived from USER and PASSWORD, so changing the
 * password signs everyone out, and from the server secret (SECURITY_SALT, or
 * the Supabase secret key; src/lib/auth/secret.ts), so a cookie is never a
 * way to test password guesses offline: without the secret no guess can be
 * checked against it. With no secret set the pair goes through scrypt
 * instead, once per process, which makes each offline guess slow.
 *
 * Signing out records the moment (site_settings admin.signed_out_at, read by
 * session.ts), and a token issued at or before it no longer verifies.
 */

export const SESSION_COOKIE = "coere_stats";
/** One working day, then sign in again. */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 12;

type Payload = {
  /** Issued at, epoch seconds. */
  iat: number;
  /** Expires at, epoch seconds. */
  exp: number;
  /** Random per-session id, so two sessions never share a cookie value. */
  jti: string;
  /** Issued at, epoch milliseconds, which signing out compares against. */
  ims: number;
};

/** The last pair the slow key was made for, so scrypt runs once per process and password. */
let slow: { pair: string; key: Buffer } | null = null;

/** The HMAC key, or null when sign-in is not configured. */
function signingKey(): Buffer | null {
  const creds = configuredCredentials();
  if (!creds) return null;
  const pair = `${creds.user.normalize("NFKC")}\u0000${creds.password.normalize("NFKC")}`;
  const secret = authSecret();
  if (secret) return createHmac("sha256", subKey(secret, "admin-session")).update(pair).digest();
  if (slow?.pair !== pair) {
    slow = { pair, key: scryptSync(pair, "coere-admin-session-v2", 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }) };
  }
  return slow.key;
}

function sign(payload: string, key: Buffer): Buffer {
  return createHmac("sha256", key).update(payload).digest();
}

/** A fresh signed token. Throws when sign-in is not configured, which the
 *  sign-in action has already ruled out. */
export function issueSessionToken(): string {
  const key = signingKey();
  if (!key) throw new Error("USER and PASSWORD must both be set to sign in.");
  const ms = Date.now();
  const now = Math.floor(ms / 1000);
  const payload: Payload = {
    iat: now,
    exp: now + SESSION_MAX_AGE_SECONDS,
    jti: randomBytes(16).toString("base64url"),
    ims: ms,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${encoded}.${sign(encoded, key).toString("base64url")}`;
}

/**
 * True only for a well formed, correctly signed, unexpired token issued
 * after `signedOutAt` (epoch milliseconds of the last sign out, 0 for none).
 */
export function verifySessionToken(value: string | undefined, signedOutAt = 0): boolean {
  const key = signingKey();
  if (!value || !key) return false;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return false;

  const encoded = value.slice(0, dot);
  const provided = Buffer.from(value.slice(dot + 1), "base64url");
  const expected = sign(encoded, key);
  // Compare before parsing: an unsigned payload should never be JSON.parse'd.
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return false;

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<Payload>;
    if (typeof payload.exp !== "number" || payload.exp <= Math.floor(Date.now() / 1000)) return false;
    return typeof payload.ims === "number" && payload.ims > signedOutAt;
  } catch {
    return false;
  }
}
