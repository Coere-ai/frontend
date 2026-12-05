import "server-only";

import { addressOf, logSecurityEventAfter } from "@/lib/security/events";
import { hitLimit, ipSubject, userSubject, type LimitAnswer } from "@/lib/security/limit";
import { securityOnce } from "@/lib/security/once";

import { authenticateDevice, type Account, type DeviceAccount } from "./device-auth";
import type { GateRefusal, SpentLimit } from "./gate-types";
import { laneBucket, rateRetryAfter, type Lane } from "./lanes";
import { deviceLimiter } from "./limiter";
import { authenticatePage } from "./page-auth";
import { authenticateService, hasServiceHeaders } from "./service-account";
import { spendRetryAfter, spentLimit } from "./spend";
import { parseBearer } from "./token";

export type { GateRefusal, SpentLimit } from "./gate-types";

/**
 * The checks every bearer route makes before it does anything, in order:
 * the token, a suspended account, the device's per minute limit and, for a
 * metered call, the spend limits: lifetime always, then the first build
 * allowance until the first memory build finishes, and after it the monthly
 * limit and the daily one when set (spend.ts). The route turns a refusal
 * into its own error shape (problem details, or Anthropic's on the proxy);
 * `limit` says which spend limit a `usage_limit` is about.
 *
 * `rate_limited` and `usage_limited` are logged once per device per window,
 * so a runaway loop does not write a security row per request.
 *
 * An AI route (`ai: true`, the Anthropic and Jev routes) also counts every
 * request with a token's shape in the shared limits (src/lib/security/limit.ts):
 * per address, asked while the token is checked, then per account a minute
 * and a day. A request with no token is refused before any of them, so it
 * costs the database nothing.
 * They hold across server instances, where the per minute lanes below are
 * kept in each instance's memory.
 *
 * The AI routes also take thin v4's cloud as an account, by the service
 * credential (`service`, service-account.ts). It then meets the same checks
 * but the per address one, with its per minute buckets keyed by the account,
 * since it has no device.
 *
 * The account routes the web Console calls (`page: true`) also take a
 * page's session when no bearer token is sent (page-auth.ts): a thin v4
 * frame's `coere_app` cookie or the site's own session, from this site's
 * pages only. The checks after it are the same; a page with no device
 * keys its per minute buckets by the account.
 */

export type GateResult<A extends Account = DeviceAccount> =
  | { ok: true; account: A }
  | { ok: false; refusal: GateRefusal; retryAfter?: number; limit?: SpentLimit };

/**
 * `suspended: "allow"` lets a suspended account through, for what a person
 * may always do about their own account: see and revoke their browsers,
 * and delete the account.
 */
export interface GateOptions {
  metered: boolean;
  lane?: Lane | "later";
  suspended?: "allow";
  ai?: boolean;
  /** Takes a page's session when no bearer token is sent (page-auth.ts). */
  page?: true;
}

/**
 * The service path, for the two AI routes alone (service-account.ts): thin
 * v4's cloud calls them for an account with the service credential. `body`
 * gives the exact bytes the MAC covers, or null when they could not be
 * read. A route without this option never takes the service headers.
 */
export interface ServiceOption {
  body: () => Promise<Uint8Array | null>;
}

export function gate(req: Request, o: GateOptions & { service: ServiceOption }): Promise<GateResult<Account>>;
export function gate(req: Request, o: GateOptions & { page: true }): Promise<GateResult<Account>>;
export function gate(req: Request, o: GateOptions): Promise<GateResult<DeviceAccount>>;
export async function gate(req: Request, o: GateOptions & { service?: ServiceOption }): Promise<GateResult<Account>> {
  if (o.service && hasServiceHeaders(req.headers)) {
    const auth = await authenticateService(req, o.service.body);
    if (!auth.ok) return { ok: false, refusal: auth.reason === "unavailable" ? "unavailable" : "signed_out" };
    // No per address limit: every cloud call comes from a few of Vercel's addresses. The account's limits hold.
    return checkAccount(req, auth.account, o);
  }
  if (o.page && req.headers.get("authorization") === null) {
    const auth = await authenticatePage(req);
    if (!auth.ok) return { ok: false, refusal: auth.reason };
    return checkAccount(req, auth.account, o);
  }
  // Never rejects (hitLimit falls back to memory), so it can run beside the token check. Counted only for a
  // header with a token's shape: one without is turned away with no database write, as before the shared limits.
  const addressHit = o.ai && parseBearer(req.headers.get("authorization")) ? hitLimit("ai.ip", ipSubject(addressOf(req.headers))) : null;
  const auth = await authenticateDevice(req);
  const address = addressHit ? await addressHit : null;
  if (address && !address.allowed) return aiRefused(address, "address", null, req.headers);
  if (!auth.ok) return { ok: false, refusal: auth.reason };
  return checkAccount(req, auth.account, o);
}

/** The checks after the caller is known, the same for a browser and for the cloud. */
async function checkAccount<A extends Account>(req: Request, account: A, o: GateOptions): Promise<GateResult<A>> {
  if (account.status === "suspended" && o.suspended !== "allow") return { ok: false, refusal: "suspended" };

  if (o.ai) {
    const subject = userSubject(account.userId);
    const [minute, day] = await Promise.all([hitLimit("ai.user", subject), hitLimit("ai.user_day", subject)]);
    if (!minute.allowed) return aiRefused(minute, "account", account, req.headers);
    if (!day.allowed) return aiRefused(day, "day", account, req.headers);
  }

  if (o.lane !== "later") {
    const rate = hitRate(account, o.lane ?? "default", req.headers);
    if (rate) return rate;
  }

  const spent = o.metered ? spentLimit(account) : null;
  if (spent) {
    noteUsageLimited(account, req.headers);
    return { ok: false, refusal: "usage_limit", retryAfter: spendRetryAfter(spent), limit: spent };
  }
  return { ok: true, account };
}

/** The per minute buckets' key: the device, or the account for a call the cloud or a page made with no device. */
export const rateKey = (account: Pick<Account, "deviceId" | "userId"> & { via?: "page" }): string =>
  account.deviceId ?? `${account.via === "page" ? "page" : "service"}:${account.userId}`;

/**
 * A refusal by one of the shared AI limits. The per minute ones are a rate
 * limit, with a retry-after of 30 seconds at most. The day's is a spent
 * daily limit, so the extension holds its queue and tries again hourly
 * instead of knocking all day. Logged once a minute per account or address.
 */
function aiRefused(answer: LimitAnswer, which: "address" | "account" | "day", account: Account | null, headers: Headers): Extract<GateResult, { ok: false }> {
  const retry = answer.allowed ? 1 : answer.retryAfterSeconds;
  const who = account?.userId ?? addressOf(headers) ?? "unknown";
  if (securityOnce.firstIn(`ai_limit:${which}:${who}`, 60_000)) {
    logSecurityEventAfter("rate_limited", { userId: account?.userId ?? null, orgId: account?.orgId ?? null, headers, reason: `AI request limit (${which})` });
  }
  if (which === "day") return { ok: false, refusal: "usage_limit", retryAfter: retry, limit: "daily" };
  return { ok: false, refusal: "rate_limited", retryAfter: rateRetryAfter(retry) };
}

/**
 * The per minute check on its own, for a route that knows its lane only
 * once it has read the body: the proxy counts a Haiku message in its own
 * bucket (lanes.ts), and calls the gate with `lane: "later"`. Null when
 * the call may go on.
 */
export function hitRate(account: Account, lane: Lane, headers: Headers): Extract<GateResult, { ok: false }> | null {
  const bucket = laneBucket(lane, rateKey(account), account.requestsPerMinute);
  const limit = deviceLimiter.hit(bucket.key, bucket.limit);
  if (limit.ok) return null;
  if (securityOnce.firstIn(`rate:${bucket.key}`, 60_000)) logSecurityEventAfter("rate_limited", { userId: account.userId, orgId: account.orgId, headers });
  return { ok: false, refusal: "rate_limited", retryAfter: rateRetryAfter(limit.retryAfterSeconds) };
}

/**
 * Logs a `rate_limited` event once a minute per device when reserve_spend
 * refuses a call as `concurrency`. The per minute lanes are now wide, so this
 * is where a runaway loop on the model calls shows in the security log.
 */
export function noteConcurrencyLimited(account: Account, headers: Headers): void {
  if (securityOnce.firstIn(`concurrency:${rateKey(account)}`, 60_000)) {
    logSecurityEventAfter("rate_limited", { userId: account.userId, orgId: account.orgId, headers });
  }
}

/** The short reason a refused hold is logged with. */
export function holdReason(refused: string): string {
  return refused === "ceiling" ? "Monthly spend ceiling reached" : `Spend limit reached (${refused})`;
}

/**
 * Logs `usage_limited` once an hour per device, for the gate and for a
 * refused spend reservation alike. `reason` says which limit, such as the
 * monthly ceiling, so the Security page can tell them apart.
 */
export function noteUsageLimited(account: Account, headers: Headers, reason?: string): void {
  if (securityOnce.firstIn(`usage:${rateKey(account)}`, 3_600_000)) {
    logSecurityEventAfter("usage_limited", { userId: account.userId, orgId: account.orgId, headers, reason: reason ?? null });
  }
}
