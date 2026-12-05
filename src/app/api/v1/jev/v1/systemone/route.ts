import { parseJson, readBody, readJson } from "@/lib/v1/body";
import { gate, holdReason, noteConcurrencyLimited, noteUsageLimited } from "@/lib/v1/gate";
import { hasServiceHeaders } from "@/lib/v1/service-account";
import { json } from "@/lib/v1/http";
import { neverSent } from "@/lib/v1/anthropic/upstream-cut";
import { JEV_BODY_CAP, JEV_URL, jevAnswerHeaders, jevForwardBody, jevModel, jevUsage, jevWorstMicros } from "@/lib/v1/jev-rules";
import { costMicros } from "@/lib/v1/prices";
import { markUpstream } from "@/lib/v1/limit-marker";
import { jevFor, jevHoldRefused } from "@/lib/v1/refusals";
import { releaseHold, reserveSpend, setHoldCharge, settleCall } from "@/lib/v1/spend-holds";

// POST /api/v1/jev/v1/systemone (docs/accounts.md 8.5)
//
// The extension's Jev calls with Coere's key. With no JEV_API_KEY set it
// answers 403, which sends the extension's classifier to Haiku at once.
// Errors are a plain {error} body, as Jev's client reads them.
//
// Like every call that spends, it holds its worst case first (reserve_spend,
// docs/accounts.md 8.10), so it meets the monthly ceiling before Jev is
// asked. The answer's cost and the hold's release are one settle_call. A
// call that never reached Jev, and an error Jev answered, let the hold go;
// a call that may have been billed unrecorded keeps it to run out, charged.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type HoldEnd = { kind: "none" } | { kind: "release" } | { kind: "keep"; charge?: number };

export async function POST(req: Request): Promise<Response> {
  const started = Date.now();
  // Thin v4's cloud signs its calls with the service credential, whose MAC covers the body, so its bytes are read first.
  const raw = hasServiceHeaders(req.headers) ? readBody(req, JEV_BODY_CAP) : null;
  const serviceBody = async (): Promise<Uint8Array | null> => {
    const read = raw ? await raw : null;
    return read?.ok ? read.bytes : null;
  };
  const g = await gate(req, { metered: true, lane: "jev", ai: true, service: { body: serviceBody } });
  if (!g.ok) return jevFor(g.refusal, g.retryAfter);
  const key = process.env.JEV_API_KEY;
  if (!key) return json({ error: "unavailable" }, 403);

  const body = raw ? parseJson(await raw) : await readJson(req, JEV_BODY_CAP);
  if (!body.ok) return json({ error: body.reason }, body.reason === "too_large" ? 413 : 400);
  const model = jevModel(body.value);
  if (!model) return json({ error: "model" }, 400);

  // What goes on is the checked body written out again, and the hold is sized by those bytes.
  const sent = jevForwardBody(body.value);
  const worst = jevWorstMicros(model, sent.byteLength);
  const held = await reserveSpend(g.account.userId, { worstMicros: worst, expectedMicros: worst }, { batch: false });
  if (!held.ok) {
    if (held.refused === "concurrency") noteConcurrencyLimited(g.account, req.headers);
    else if (held.refused !== null && held.refused !== "pending") noteUsageLimited(g.account, req.headers, holdReason(held.refused));
    return jevHoldRefused(held.refused);
  }

  // Until the call says otherwise it may have been billed, so its hold stays.
  let end: HoldEnd = { kind: "keep" };
  try {
    let up: Response;
    try {
      up = await fetch(JEV_URL, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: sent as BodyInit,
        signal: req.signal,
        cache: "no-store",
      });
    } catch (error) {
      if (neverSent(error)) end = { kind: "release" };
      return json({ error: "upstream_unreachable" }, 502);
    }
    // Jev refusing Coere's own key must not read as the person being signed out.
    if (up.status === 401 || up.status === 403) {
      end = { kind: "release" };
      await up.body?.cancel().catch(() => {});
      console.error("jev refused the server key", up.status);
      return json({ error: "unavailable" }, 403);
    }
    const text = await up.text();
    if (up.ok) {
      let answer: unknown = null;
      try {
        answer = JSON.parse(text);
      } catch {}
      const usage = jevUsage(answer, model);
      const tokens = { input: usage.input, output: 0, cacheRead: 0, cacheWrite: 0 };
      const cost = costMicros(usage.model, tokens, "direct");
      const settled = await settleCall(g.account, held.holdId, "jev", [{ model: usage.model, tokens, costMicros: cost }], {
        status: up.status,
        durationMs: Date.now() - started,
        requestId: null,
      });
      end = settled ? { kind: "none" } : { kind: "keep", charge: cost };
    } else {
      // An error Jev answered is not billed.
      end = { kind: "release" };
    }
    // Jev's own 429 is marked as the upstream's, so the extension can tell it from the site's lanes.
    return new Response(text, { status: up.status, headers: markUpstream(jevAnswerHeaders(up.headers), up.status) });
  } finally {
    if (end.kind === "release") await releaseHold(held.holdId);
    if (end.kind === "keep") {
      console.error("jev hold kept to run out");
      if (end.charge !== undefined) await setHoldCharge(held.holdId, end.charge);
    }
  }
}
