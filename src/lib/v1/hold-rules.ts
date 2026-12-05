import type { SpentLimit } from "./gate-types";
import type { TokenCounts } from "./prices";
import { refusedLimit } from "./spend";

/**
 * The numbers reserve_spend is called with, and how its answer reads
 * (docs/accounts.md 8.10). Kept apart from spend-holds.ts, which talks to
 * the database, so the tests can read them.
 */

/**
 * How long a hold counts when its call never lets it go: the proxy route's
 * 300 second maxDuration and a minute more. It was 900, so each call Vercel
 * cut off at 300 s kept its hold for ten minutes after, and a few of them
 * filled the first build allowance. If the route moves to 800 seconds on
 * Vercel Pro, this goes to 860 (and the extension's timeout to 830 s).
 */
export const HOLD_SECONDS = 360;

/**
 * How far all of an account's calls in flight together may pass a limit if
 * every one used its worst case: $5. reserve_spend weighs the limit by each
 * call's expected cost, so this is what bounds the rest.
 */
export const OVERRUN_MICROS = 5_000_000;

/** The most holds an account may have at once. Haiku calls meet it; Sonnet calls meet the overrun bound first. */
export const MAX_LIVE_HOLDS = 128;

/** The retry-after a pending refusal names: about how long a message call takes to answer. */
export const PENDING_RETRY_SECONDS = 10;

/** The retry-after a concurrency refusal names: a hold goes every few hundred milliseconds in a busy build. */
export const CONCURRENCY_RETRY_SECONDS = 2;

/**
 * `pending`: the call fits the limit on its own, and only the expected cost
 * of other calls still in flight fills it. Their holds go as each answers, so
 * the proxy asks for a short wait instead of reporting a spent limit, which
 * the extension holds for an hour.
 *
 * `concurrency`: the account has MAX_LIVE_HOLDS calls in flight, or their
 * worst cases together could pass a limit by more than OVERRUN_MICROS. A
 * wait of a moment, until some of them answer.
 *
 * `site_budget`: the account is in its first build and today's first build
 * spend across the whole site has reached budget.first_build_daily
 * (site_settings). Answered as a spent limit, so the extension holds its
 * queue and tries again hourly.
 *
 * `ceiling`: the account's month, every hold and this call's worst case
 * would pass the monthly ceiling every account has (site_settings
 * spend.monthly_ceiling, $10 unless the operator changed it; migration
 * 20261203200000_spend_cap). Answered as a spent month.
 *
 * `refused: null` means reserve_spend could not be asked.
 */
export type Reservation =
  | { ok: true; holdId: string }
  | { ok: false; refused: SpentLimit }
  | { ok: false; refused: null }
  | { ok: false; refused: "pending" }
  | { ok: false; refused: "concurrency" }
  | { ok: false; refused: "site_budget" }
  | { ok: false; refused: "ceiling" };

/** A reserve_spend row as a Reservation. A refusal it does not know reads as the month, as before. */
export function readReservation(data: unknown): Reservation {
  const row = (Array.isArray(data) ? data[0] : data) as { hold_id?: unknown; refused?: unknown } | null | undefined;
  if (typeof row?.hold_id === "string" && row.hold_id) return { ok: true, holdId: row.hold_id };
  const refused = typeof row?.refused === "string" ? row.refused : null;
  if (refused === "pending" || refused === "concurrency" || refused === "site_budget" || refused === "ceiling") return { ok: false, refused };
  return { ok: false, refused: refusedLimit(refused) };
}

/**
 * The refusal in an error the trigger on spend_holds raised ("spend_cap:
 * <reason>", Postgres code P0001), or null for any other error. Only the
 * four argument reserve_spend, which an older site calls, meets it.
 */
export function capRefusal(error: { code?: string; message?: string } | null | undefined): Reservation | null {
  if (error?.code !== "P0001") return null;
  const m = /^spend_cap: ([a-z_]+)$/.exec(error.message ?? "");
  return m ? readReservation({ hold_id: null, refused: m[1] }) : null;
}

/** The arguments of the seven argument reserve_spend. */
export function reserveArgs(userId: string, cost: { worstMicros: number; expectedMicros: number }, o: { batch: boolean }) {
  const worst = Math.max(0, Math.ceil(cost.worstMicros));
  return {
    p_user: userId,
    p_amount: worst,
    p_ttl_seconds: HOLD_SECONDS,
    p_batch: o.batch,
    // A batch's hold is its worst case, and an expected cost is never read above it.
    p_expected: o.batch ? worst : Math.min(worst, Math.max(0, Math.ceil(cost.expectedMicros))),
    p_overrun: OVERRUN_MICROS,
    p_max_live: MAX_LIVE_HOLDS,
  };
}

/** PostgREST's code for a function it does not know: the migration has not run yet. */
export const UNKNOWN_FUNCTION = "PGRST202";

/** Whether an error means the function is not there yet: a migration has not run. */
export function isUnknownFunction(error: { code?: string } | null | undefined): boolean {
  return error?.code === UNKNOWN_FUNCTION;
}

/** Whether reserve_spend's error means the seven argument function is not there yet, so the four argument one is asked. */
export function wantsWorstOnly(error: { code?: string } | null | undefined): boolean {
  return isUnknownFunction(error);
}

/** The four argument reserve_spend's arguments, which hold the worst case alone. */
export function worstOnlyArgs(args: ReturnType<typeof reserveArgs>) {
  return { p_user: args.p_user, p_amount: args.p_amount, p_ttl_seconds: HOLD_SECONDS, p_batch: args.p_batch };
}

/**
 * What happened to a call that holds spend, for what becomes of its hold.
 *
 * - `settled`: settle_call recorded the cost and let the hold go itself.
 * - `stored`: store_batch stored a new batch, whose reservation now counts
 *   in the hold's place, and let the hold go in the same transaction.
 * - `upstream_error`: Anthropic answered an error, which it does not bill.
 * - `not_stored`: the batch was cancelled because it could not be stored.
 * - `unsent`: the connection to Anthropic never opened (neverSent in
 *   upstream-cut.ts), so Anthropic never had the request.
 * - `aborted`, `timeout`, `unreachable`: the call ended without an answer,
 *   after the request may have reached Anthropic.
 * - `read_failed`: the answer's body could not be read.
 * - `record_failed`: the cost was known but could not be recorded, after a
 *   second try.
 */
export type HoldEvent =
  | "settled"
  | "upstream_error"
  | "stored"
  | "not_stored"
  | "unsent"
  | "aborted"
  | "timeout"
  | "unreachable"
  | "read_failed"
  | "record_failed";

/**
 * A hold goes only once its call's cost is known: recorded, or nothing to
 * record. When Anthropic may have billed a call whose cost was never
 * recorded, the hold stays and runs out at HOLD_SECONDS, so that spend
 * keeps counting against the limits instead of vanishing at once. Whether
 * Anthropic bills a call its caller aborted is not measured, so a call that
 * holds spend no longer follows its caller (followedSignal), and `aborted`
 * comes only from a call that holds nothing.
 *
 * A batch create whose forward failed lets its hold go. Anthropic may hold
 * the batch if the connection broke after the request went, but the proxy
 * never stored it, so no one can read its results or gain from it, and its
 * worst case may be more than the person has left. Its hold is kept only
 * when the answer came and its body could not be read.
 */
export function holdOutcome(event: HoldEvent, o: { batch?: boolean } = {}): "none" | "release" | "keep" {
  switch (event) {
    case "settled":
    case "stored":
      return "none";
    case "upstream_error":
    case "not_stored":
    case "unsent":
      return "release";
    case "aborted":
    case "timeout":
    case "unreachable":
      return o.batch ? "release" : "keep";
    default:
      return "keep";
  }
}

/**
 * Lets a hold go whose call cost nothing or whose cost is counted elsewhere.
 * The delete is tried, then the hold's charge is set to nothing, then the
 * delete once more: a hold left behind is charged when it runs out, and a
 * charge of nothing keeps that from charging a call Anthropic never billed.
 * True when the hold went or will charge nothing.
 */
export async function letHoldGo(steps: { remove: () => Promise<boolean>; zero: () => Promise<boolean> }): Promise<boolean> {
  const tried = async (step: () => Promise<boolean>) => {
    try {
      return await step();
    } catch {
      return false;
    }
  };
  if (await tried(steps.remove)) return true;
  const zeroed = await tried(steps.zero);
  return (await tried(steps.remove)) || zeroed;
}

/**
 * What a kept hold is charged when it runs out unreleased (charge_micros;
 * reserve_spend records it as spend before it deletes the hold), or null
 * for its worst case. An expired hold used to be deleted for free, so a
 * call that outran the route could be repeated forever with nothing
 * charged. A cost known but not recorded is charged as it is. Every other
 * kept hold (the proxy's 285 s cut, a connection that broke after it
 * opened, a failed read, a lost record, a killed function) is charged its
 * worst case, because what Anthropic billed for it is not known, and the
 * monthly ceiling counts only what is bounded.
 *
 * A call that ended early used to be charged its expected cost and the
 * output it could have made in the time it ran. A caller could drop the
 * connection a second in and have a few cents charged while Anthropic
 * billed the whole run, which let an account pass the ceiling. A call
 * that holds spend is now seen through its caller going (followedSignal),
 * so closing a tab mid build is settled at its real cost instead.
 */
export function keptCharge(
  event: HoldEvent,
  call: { model: string | null; worstMicros: number; expectedMicros: number; elapsedMs: number; knownMicros?: number; batch?: boolean },
): number | null {
  if (holdOutcome(event, { batch: call.batch }) !== "keep") return null;
  if (event === "record_failed" && call.knownMicros !== undefined) return Math.max(0, Math.ceil(call.knownMicros));
  return null;
}

/** A signal no caller ever aborts. */
const NEVER = new AbortController().signal;

/**
 * The caller's signal a forward follows. A keyed message (replay.ts) does
 * not follow it: once Chrome closes or the laptop sleeps, the call runs to
 * its answer, is settled once and is kept sealed for the rerun, so its hold
 * goes when Anthropic answers instead of being kept to run out and charged,
 * and the rerun pays nothing. Nor does any other call that holds spend
 * (`held`): Anthropic may bill a call whose caller went, so the proxy waits
 * for the answer and settles its real cost. Otherwise a caller who drops
 * the connection could leave Anthropic billing a whole run that was never
 * metered. The proxy's own 285 s cut still ends both. A call that holds
 * nothing (a count, a batch read) follows its caller, as before.
 */
export function followedSignal(caller: AbortSignal, o: { keyed: boolean; held?: boolean }): AbortSignal {
  return o.keyed || o.held === true ? NEVER : caller;
}

/** One model's share of a call, as settle_call and meter_batch take it. */
export interface UsageShare {
  model: string;
  tokens: TokenCounts;
  costMicros: number;
}

/** The kinds of call settle_call records: usage_events.kind allows each. */
export type SettleKind = "message" | "count_tokens" | "jev";

/** The arguments of settle_call: the call's usage rows, then its hold, if it has one. */
export function settleArgs(
  account: { userId: string; deviceId: string | null },
  holdId: string | null,
  kind: SettleKind,
  rows: UsageShare[],
  o: { status: number; durationMs: number; requestId: string | null },
) {
  return {
    p_hold: holdId,
    p_user: account.userId,
    p_device: account.deviceId,
    p_kind: kind,
    p_rows: rows.map((r) => ({
      model: r.model || null,
      input: r.tokens.input,
      output: r.tokens.output,
      cacheWrite: r.tokens.cacheWrite,
      cacheRead: r.tokens.cacheRead,
      costMicros: r.costMicros,
    })),
    p_status: o.status,
    p_duration_ms: Math.max(0, Math.round(o.durationMs)),
    p_request_id: o.requestId?.slice(0, 120) ?? null,
  };
}
