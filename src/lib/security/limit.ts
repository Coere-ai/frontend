import "server-only";

import { supabase, supabaseConfigured } from "@/lib/supabase";

import { securityOnce } from "./once";
import { createSharedLimiter, limitKey, userSubject, type LimitAnswer, type LimitName } from "./limit-core";

export { deviceSubject, ipSubject, LIMITS, limitKey, userSubject, type LimitAnswer, type LimitName } from "./limit-core";

/**
 * The one shared limiter every server instance uses (limit-core.ts). When
 * the database cannot answer it says so in the server log at most once a
 * minute per bucket, with the error's code only.
 */
const shared = createSharedLimiter({
  rpc: (fn, args) => {
    if (!supabaseConfigured()) return Promise.resolve({ data: null, error: { code: "not_configured" } });
    return supabase().rpc(fn, args);
  },
  onFallback: (name, code) => {
    if (code !== "not_configured" && securityOnce.firstIn(`limit_fallback:${name}`, 60_000)) console.error("rate limit held in memory", name, code);
  },
});

/** Counts one hit of `subject` (ipSubject, userSubject) in the bucket. */
export function hitLimit(name: LimitName, subject: string, cost = 1): Promise<LimitAnswer> {
  return shared.hit(name, subject, cost);
}

/** Gives one hit back, for a try that did nothing. */
export function refundLimit(name: LimitName, subject: string): Promise<void> {
  return shared.refund(name, subject);
}

/** Reads the count without adding to it. */
export function peekLimit(name: LimitName, subject: string): Promise<LimitAnswer> {
  return shared.peek(name, subject);
}

/** The shared limiter in the shape src/lib/auth/sign-in-limit.ts takes. */
export const sharedLimits = { hit: (name: LimitName, subject: string) => hitLimit(name, subject), peek: peekLimit };

/**
 * Whether the operator lifted this device or address from the sign up
 * limits on the Security page (security_lifted). False when the database
 * cannot answer, so a lift never opens more than it was meant to.
 */
export async function isLifted(kind: "ip" | "device", subject: string): Promise<boolean> {
  if (!supabaseConfigured()) return false;
  try {
    const { data, error } = await supabase().rpc("security_lifted", { p_kind: kind, p_key_hash: limitKey(subject) });
    return !error && data === true;
  } catch {
    return false;
  }
}

/** A per account limiter in the shape src/lib/account/export.ts takes. */
export function accountLimiter(name: LimitName) {
  return {
    async hit(userId: string): Promise<{ ok: true } | { ok: false; retryAfterSeconds: number }> {
      const answer = await hitLimit(name, userSubject(userId));
      return answer.allowed ? { ok: true } : { ok: false, retryAfterSeconds: answer.retryAfterSeconds };
    },
    refund: (userId: string) => refundLimit(name, userSubject(userId)),
  };
}
