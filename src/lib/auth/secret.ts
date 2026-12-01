import { createHmac } from "node:crypto";

/**
 * The server secret behind email code hashes, the device cookie's signature
 * and the sealed pending step cookie: SECURITY_SALT, or the Supabase secret
 * key when it is unset. Each use gets its own key, made from the secret and
 * a label, so a value made for one use is never valid for another.
 *
 * Unlike the limiter, there is no built in fallback: with neither set, these
 * steps are not available, rather than signed with a value anyone can read
 * in the source.
 */

export function authSecret(env: Record<string, string | undefined> = process.env): string | null {
  return env.SECURITY_SALT || env.SUPABASE_SECRET_KEY || null;
}

/** 32 bytes for one use of the secret. */
export function subKey(secret: string, label: string): Buffer {
  return createHmac("sha256", secret).update(`coere-auth-v1:${label}`).digest();
}
