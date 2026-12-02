import { anthropicError } from "./anthropic/errors";
import { limitWord, type GateRefusal, type SpentLimit } from "./gate-types";
import { CONCURRENCY_RETRY_SECONDS, PENDING_RETRY_SECONDS, type Reservation } from "./hold-rules";
import { spendRetryAfter } from "./spend";
import { json, problem } from "./http";
import { LIMIT_HEADER } from "./limit-marker";

/**
 * A gate refusal in each route family's own shape: problem details on most
 * routes, Anthropic's error body on the proxy, and Jev's plain
 * `{error}` body (docs/accounts.md 8, 8.4, 8.5). `limit` names the spend
 * limit of a `usage_limit`; without it the month is meant.
 */

const LIMIT_TITLES: Record<"lifetime" | "daily", string> = { lifetime: "Lifetime limit reached", daily: "Daily limit reached" };

export function problemFor(refusal: GateRefusal, retryAfter?: number, limit?: SpentLimit): Response {
  const word = limit ? limitWord(limit) : "monthly";
  const title = refusal === "usage_limit" && word !== "monthly" ? LIMIT_TITLES[word] : undefined;
  return problem(refusal, refusal === "rate_limited" || refusal === "usage_limit" ? retryAfter : undefined, title);
}

export function anthropicFor(refusal: GateRefusal, retryAfter?: number, limit?: SpentLimit): Response {
  if (refusal === "rate_limited") return anthropicError("rate_limited", { retryAfter, source: "per-minute" });
  return anthropicError(refusal, { limit });
}

const JEV_MESSAGE: Record<GateRefusal, string> = {
  signed_out: "signed_out",
  suspended: "account_suspended",
  rate_limited: "rate_limited",
  usage_limit: "usage_limit",
  unavailable: "unavailable",
};

const JEV_STATUS: Record<GateRefusal, number> = {
  signed_out: 401,
  suspended: 403,
  rate_limited: 429,
  usage_limit: 429,
  unavailable: 503,
};

/**
 * A spent limit is a 429 on Jev's routes, as Jev's client reads it, but it is
 * no rate limit, so it carries no `x-coere-limit`: each value there means
 * "try again soon", and a spent limit waits for the month or the operator.
 */
export function jevFor(refusal: GateRefusal, retryAfter?: number): Response {
  const extra: Record<string, string> = {};
  if (retryAfter !== undefined && (refusal === "rate_limited" || refusal === "usage_limit")) {
    extra["retry-after"] = String(Math.max(1, Math.ceil(retryAfter)));
  }
  if (refusal === "rate_limited") extra[LIMIT_HEADER] = "per-minute";
  return json({ error: JEV_MESSAGE[refusal] }, JEV_STATUS[refusal], extra);
}

/**
 * A refused Jev hold in Jev's shape: calls in flight are a short wait marked
 * as such, a spent limit or the monthly ceiling a 429 that waits for the
 * month (the extension then sorts on Haiku, which meets the same ceiling),
 * and no answer from reserve_spend a 503.
 */
export function jevHoldRefused(refused: Extract<Reservation, { ok: false }>["refused"]): Response {
  if (refused === null) return json({ error: "unavailable" }, 503);
  if (refused === "pending") return json({ error: "rate_limited" }, 429, { "retry-after": String(PENDING_RETRY_SECONDS), [LIMIT_HEADER]: "spend-pending" });
  if (refused === "concurrency") return json({ error: "rate_limited" }, 429, { "retry-after": String(CONCURRENCY_RETRY_SECONDS), [LIMIT_HEADER]: "concurrency" });
  const limit: SpentLimit = refused === "ceiling" ? "monthly" : refused === "site_budget" ? "daily" : refused;
  return jevFor("usage_limit", spendRetryAfter(limit));
}
