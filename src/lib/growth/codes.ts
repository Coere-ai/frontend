import { randomBytes } from "node:crypto";

/**
 * Invite and referral codes (docs/accounts.md 2 and 17).
 *
 * - An invite code is 16 random bytes, a 128 bit number written in base62
 *   and left padded to 22 characters. It is the only key to the invite, so
 *   it is long enough that guessing one is hopeless.
 * - A referral code is 5 random bytes as 8 characters of lowercase
 *   Crockford base32 (no i, l, o or u), short enough to type. It is not a
 *   secret: it names no one, and typed checks are limited per address.
 *
 * Neither is ever written to a log.
 */

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const CROCKFORD = "0123456789abcdefghjkmnpqrstvwxyz";

export const INVITE_CODE = /^[0-9A-Za-z]{22}$/;
export const REFERRAL_CODE = /^[0-9a-hjkmnp-tv-z]{8}$/;

export function newInviteCode(): string {
  let n = BigInt(`0x${randomBytes(16).toString("hex")}`);
  let out = "";
  while (n > BigInt(0)) {
    out = BASE62[Number(n % BigInt(62))] + out;
    n /= BigInt(62);
  }
  return out.padStart(22, "0");
}

export function newReferralCode(): string {
  const bytes = randomBytes(5);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out;
}

export type TypedCode = { kind: "invite"; code: string } | { kind: "referral"; code: string };

/**
 * A code a person typed: spaces and dashes go. 22 characters of base62 is
 * an invite, case kept. Anything else is lowercased, with o read as 0 and
 * i and l as 1, as Crockford base32 reads them, and 8 characters of the
 * referral alphabet is a referral. Null for anything else.
 */
export function normalizeTypedCode(raw: unknown): TypedCode | null {
  if (typeof raw !== "string" || raw.length > 80) return null;
  const bare = raw.replace(/[\s-]+/g, "");
  if (INVITE_CODE.test(bare)) return { kind: "invite", code: bare };
  const ref = bare.toLowerCase().replace(/o/g, "0").replace(/[il]/g, "1");
  if (REFERRAL_CODE.test(ref)) return { kind: "referral", code: ref };
  return null;
}

/**
 * The code in a link's path (/r/<code>): decoded, then read as a typed
 * code. A malformed escape such as a lone `%` reads as no code, so the link
 * still goes home rather than failing.
 */
export function codeFromPath(raw: string): TypedCode | null {
  try {
    return normalizeTypedCode(decodeURIComponent(raw));
  } catch {
    return null;
  }
}
