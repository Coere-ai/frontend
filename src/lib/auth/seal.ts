import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { subKey } from "./secret";

/**
 * Seals a small value for a cookie with AES-256-GCM: unreadable and
 * unchangeable without the server secret, and refused after `expiresAt`.
 * The pending step of sign up and sign in rides in one (pending.ts), since
 * an account is made only after its code is right and the password has to
 * wait somewhere until then. Nothing sealed is ever stored in the database
 * or a log.
 *
 * Each label gets its own key, so a value sealed for one cookie never opens
 * as another.
 */

interface Envelope<T> {
  v: T;
  exp: number;
}

const b64 = (b: Buffer) => b.toString("base64url");

export function seal<T>(secret: string, label: string, value: T, expiresAt: number): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", subKey(secret, `seal:${label}`), iv);
  cipher.setAAD(Buffer.from(label));
  const body = Buffer.concat([cipher.update(JSON.stringify({ v: value, exp: expiresAt } satisfies Envelope<T>), "utf8"), cipher.final()]);
  return `${b64(iv)}.${b64(cipher.getAuthTag())}.${b64(body)}`;
}

/** The value, or null when it was changed, sealed with another key or label, malformed or expired. */
export function unseal<T>(secret: string, label: string, sealed: unknown, now = Date.now()): T | null {
  if (typeof sealed !== "string" || sealed.length > 4096) return null;
  const parts = sealed.split(".");
  if (parts.length !== 3) return null;
  try {
    const [iv, tag, body] = parts.map((p) => Buffer.from(p, "base64url"));
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = createDecipheriv("aes-256-gcm", subKey(secret, `seal:${label}`), iv);
    decipher.setAAD(Buffer.from(label));
    decipher.setAuthTag(tag);
    const text = Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
    const env = JSON.parse(text) as Envelope<T>;
    if (typeof env?.exp !== "number" || env.exp <= now) return null;
    return env.v;
  } catch {
    return null;
  }
}
