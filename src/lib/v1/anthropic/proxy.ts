import "server-only";

import { supabase } from "@/lib/supabase";

import type { Account } from "../device-auth";
import { gate, hitRate, holdReason, noteConcurrencyLimited, noteUsageLimited } from "../gate";
import { holdOutcome, keptCharge, type HoldEvent } from "../hold-rules";
import { messageLane } from "../lanes";
import { releaseHold, reserveSpend, setHoldCharge } from "../spend-holds";
import { anthropicFor } from "../refusals";
import { hasServiceHeaders } from "../service-account";
import { parseBearer } from "../token";
import { relayAnswer } from "./answers";
import { listOwnBatches } from "./batch-list";
import { ownsBatch } from "./batches";
import { anthropicError, holdRefusedAnswer } from "./errors";
import { forwardToAnthropic } from "./forward";
import { matchAnthropicPath, outlivesCaller, upstreamSearch, upstreamUrl, type AnthropicOp } from "./paths";
import { cutLeftMs } from "./upstream-cut";
import { checkRequest, readRequest, rulesFor, type Prepared } from "./prepare";
import { bodySha256, openReplay, readCallKey, replayStoreOf, type ReplayClaim } from "./replay";

/**
 * The Anthropic proxy (docs/accounts.md 8.4), in the order its checks run:
 * the path, the device (token, suspended, per minute, and the spend limits
 * for calls that start new spend), the server's key, the
 * request itself (a message's per minute check comes here, once its model
 * names its lane), batch ownership, the hold on the call's cost, then
 * the forward and the answer. The gate also counts every call in the shared
 * per address and per account AI limits. Every 429 says which of these refused it in
 * `x-coere-limit` (limit-marker.ts), and so does the 504 for a call cut at
 * 285 s (`duration`). The body's bytes are read while the device check
 * runs, once the header has a token's shape, so that lookup hides behind
 * the upload; they are parsed and checked against Coere's prompts only once
 * the gate has passed the device.
 * A message's usage and its hold's release are one settle_call before the
 * answer goes; a hold whose call may have been billed unrecorded is kept to
 * run out (holdOutcome in hold-rules.ts), and is charged as spend when it
 * does (keptCharge, its worst case unless its cost is known), so a call
 * that outruns the route is never free. A call that holds spend is seen
 * through its caller going, so its real cost is settled. A
 * call that never reached Anthropic, and a batch create whose forward
 * failed, let their holds go. A keyed message (replay.ts) is looked up
 * before any hold: a rerun of an answered call gets its sealed answer back
 * with no hold and no charge, and a new one is seen through its caller
 * going and its answer kept sealed for 24 hours. The 285 s cut counts from
 * the route's start, so no wait before the forward carries a call past the
 * route's 300 s.
 *
 * Thin v4's cloud calls here for an account with the service credential
 * instead of a device token (gate.ts, service-account.ts). Its body is read
 * before the gate, since the credential's MAC covers it, and its calls have
 * no device, so its keyed calls are kept per account (replay.ts).
 */

/** Calls that start new spend, so the spend limits are checked first. Results of a batch already paid for are not held back. */
const STARTS_SPEND = new Set<AnthropicOp["op"]>(["message", "batch_create"]);

export async function proxyAnthropic(req: Request, segments: string[]): Promise<Response> {
  const started = Date.now();
  const op = matchAnthropicPath(req.method, segments);
  if (!op) return anthropicError("not_found");

  // A message's per minute bucket follows its model, read from the body, so its check waits for the body.
  const later = op.op === "message";
  // The bytes are read while device_auth runs. Never rejects, so a refusal below may leave it to finish on its own.
  // A call from thin v4's cloud is read first too: its service credential's MAC covers the body.
  const reading = parseBearer(req.headers.get("authorization")) || hasServiceHeaders(req.headers) ? readRequest(req, op) : null;
  // The exact bytes for the MAC: none for a call that carries no body here, null when the read was refused.
  const serviceBody = async (): Promise<Uint8Array | null> => {
    const raw = reading ? await reading : null;
    return raw?.ok ? (raw.bytes ?? new Uint8Array(0)) : null;
  };
  // The batch calls count in the message lane, so the plan's own lane is left to the account, settings and memory routes.
  const g = await gate(req, {
    metered: STARTS_SPEND.has(op.op),
    lane: later ? "later" : op.op === "count_tokens" ? "count" : "message",
    ai: true,
    service: { body: serviceBody },
  });
  if (!g.ok) return anthropicFor(g.refusal, g.retryAfter, g.limit);
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return anthropicError("unavailable");

  // Parsed and checked only now, so a caller the gate refused costs no parse and writes no prompt line.
  const prepared = checkRequest(await (reading ?? readRequest(req, op)), op, rulesFor(g.account.planId), g.account.userId);
  if (later) {
    const rate = hitRate(g.account, messageLane(prepared.ok ? prepared.model : undefined), req.headers);
    if (rate) return anthropicFor(rate.refusal, rate.retryAfter);
  }
  if (!prepared.ok) return anthropicError(prepared.error, { model: prepared.model });

  // A keyed message (replay.ts): a rerun of a call already answered gets that answer with no hold and no
  // charge, one still running is waited for, and a new one is seen through and kept for its rerun.
  const callKey = op.op === "message" ? readCallKey(req.headers) : null;
  let claim: ReplayClaim | null = null;
  if (callKey) {
    const row = { userId: g.account.userId, deviceId: g.account.deviceId, key: callKey.key, bodySha: await bodySha256(prepared.body) };
    const opened = await openReplay(replayStoreOf(supabase), row, callKey.seal);
    if (opened.kind === "answer") return opened.res;
    if (opened.kind === "claimed") claim = opened.claim;
  }
  try {
    return await forwardAndSettle(req, segments, op, prepared, g.account, apiKey, started, claim);
  } finally {
    await claim?.drop();
  }
}

/** The batch checks, the hold, the forward and the answer, for a call the gate and the checks passed. */
async function forwardAndSettle(
  req: Request,
  segments: string[],
  op: AnthropicOp,
  prepared: Extract<Prepared, { ok: true }>,
  account: Account,
  apiKey: string,
  started: number,
  claim: ReplayClaim | null,
): Promise<Response> {
  if ("batchId" in op) {
    const owned = await ownsBatch(account.userId, op.batchId);
    if (owned === null) return anthropicError("unavailable");
    if (!owned) return anthropicError("not_found");
  }

  if (op.op === "batch_list") {
    return listOwnBatches(account.userId, new URL(req.url).searchParams, { apiKey, version: req.headers.get("anthropic-version"), beta: prepared.beta });
  }

  // The gate saw spend already recorded; this holds the call's cost against
  // what is left, counting every other call still in flight.
  let holdId: string | null = null;
  if (STARTS_SPEND.has(op.op)) {
    const cost = { worstMicros: prepared.worstMicros, expectedMicros: prepared.expectedMicros };
    const held = await reserveSpend(account.userId, cost, { batch: op.op === "batch_create" });
    if (!held.ok) {
      // A concurrency refusal logs a security event once a minute; a spent limit counts as before.
      if (held.refused === "concurrency") noteConcurrencyLimited(account, req.headers);
      else if (held.refused !== null && held.refused !== "pending") noteUsageLimited(account, req.headers, holdReason(held.refused));
      if (held.refused === "site_budget") console.error("the site's first build budget for today is spent");
      return holdRefusedAnswer(held.refused);
    }
    holdId = held.holdId;
  }
  // Until the call says otherwise, its cost is unknown and its hold stays.
  let event: HoldEvent = "unreachable";
  let knownMicros: number | undefined;
  const forwarded = Date.now();
  try {
    const url = upstreamUrl(segments, upstreamSearch(new URL(req.url).searchParams));
    // The cut counts from the route's start, so the time the checks took comes off it.
    const up = await forwardToAnthropic(req, {
      url,
      apiKey,
      beta: prepared.beta,
      body: prepared.body,
      seenThrough: outlivesCaller(op),
      keyed: claim !== null,
      held: holdId !== null,
      cutMs: cutLeftMs(forwarded - started),
    });
    if (!up.ok) {
      event = up.why;
      return anthropicError(up.why === "timeout" ? "duration" : "upstream");
    }
    const relayed = await relayAnswer(up.res, {
      account,
      op,
      started,
      requestCount: prepared.requestCount,
      model: prepared.model ?? null,
      worstMicros: prepared.worstMicros,
      upstream: { apiKey, version: req.headers.get("anthropic-version"), beta: prepared.beta },
      holdId,
      cut: up.cut,
    });
    event = relayed.event;
    knownMicros = relayed.knownMicros;
    // Sealed and kept only once it was settled, so a rerun is never answered with an answer nobody paid for.
    await claim?.finish(relayed.res, relayed.event === "settled");
    return relayed.res;
  } finally {
    const batch = op.op === "batch_create";
    const outcome = holdOutcome(event, { batch });
    if (holdId && outcome === "release") await releaseHold(holdId);
    if (holdId && outcome === "keep") {
      console.error("hold kept to run out", event);
      const call = { model: prepared.model ?? null, worstMicros: prepared.worstMicros, expectedMicros: prepared.expectedMicros, elapsedMs: Date.now() - forwarded, knownMicros, batch };
      const charge = keptCharge(event, call);
      if (charge !== null) await setHoldCharge(holdId, charge);
    }
  }
}
