import "server-only";

import { supabase, supabaseConfigured } from "@/lib/supabase";

import { securityOnce } from "./once";
import { createSharedLimiter, limitKey, type LimitAnswer, type LimitName } from "./limit-core";

export { LIMITS, limitKey, type LimitAnswer, type LimitName } from "./limit-core";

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

/** Counts one hit of `subject` ("ip:<address>", "user:<id>") in the bucket. */
export function hitLimit(name: LimitName, subject: string, cost = 1): Promise<LimitAnswer> {
  return shared.hit(name, subject, cost);
}

/** Gives one hit back, for a try that did nothing. */
export function refundLimit(name: LimitName, subject: string): Promise<void> {
  return shared.refund(name, subject);
}

/** The subject for an address: the address itself, or "unknown" when the platform gave none. */
export const ipSubject = (address: string | null): string => `ip:${address ?? "unknown"}`;
export const userSubject = (id: string): string => `user:${id}`;
export const deviceSubject = (id: string): string => `device:${id}`;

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
