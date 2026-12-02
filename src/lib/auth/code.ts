import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

import { subKey } from "./secret";

/**
 * The 6 digit codes Coere sends by email (docs/accounts.md 3). A code comes
 * from the operating system's strong random source, lasts 10 minutes and
 * allows 5 tries (the database counts them, migration
 * 20261203100000_email_auth). Only a keyed hash is stored, keyed over the
 * code's own id, so the table alone cannot be turned back into codes, and
 * the check compares two fixed length digests in constant time.
 */

export const CODE_DIGITS = 6;
export const CODE_MINUTES = 10;
export const CODE_TRIES = 5;
export const RESEND_SECONDS = 60;

export type CodePurpose = "sign_up" | "sign_in" | "reset" | "add_email";

/** Six digits, leading zeros kept. */
export function makeCode(): string {
  return String(randomInt(0, 10 ** CODE_DIGITS)).padStart(CODE_DIGITS, "0");
}

/** What a person typed, as six digits, or null. Spaces and dashes are dropped, since a code is often pasted as "123 456". */
export function cleanCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/[\s-]/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}

/** The stored form: 64 hex characters of HMAC-SHA256 over the code's id and the code. */
export function codeHash(secret: string, id: string, code: string): string {
  return createHmac("sha256", subKey(secret, "email-code")).update(`${id}:${code}`).digest("hex");
}

const HEX64 = /^[0-9a-f]{64}$/;

/**
 * Whether the typed code is the one stored. Always hashes and always
 * compares, also for input that is not six digits, so a wrong guess of any
 * shape takes the same time.
 */
export function codeMatches(secret: string, id: string, stored: string, typed: unknown): boolean {
  const code = cleanCode(typed);
  const mine = Buffer.from(codeHash(secret, id, code ?? "not-a-code"), "hex");
  const theirs = Buffer.from(HEX64.test(stored) ? stored : "0".repeat(64), "hex");
  return timingSafeEqual(mine, theirs) && code !== null && HEX64.test(stored);
}
