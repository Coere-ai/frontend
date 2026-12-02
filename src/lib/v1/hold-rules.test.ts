import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { expectedCaseMicros, worstCaseMicros } from "./anthropic/worst-case";
import { cutSignal } from "./anthropic/upstream-cut";
import {
  CONCURRENCY_RETRY_SECONDS,
  followedSignal,
  holdOutcome,
  keptCharge,
  letHoldGo,
  settleArgs,
  HOLD_SECONDS,
  MAX_LIVE_HOLDS,
  OVERRUN_MICROS,
  PENDING_RETRY_SECONDS,
  readReservation,
  reserveArgs,
  UNKNOWN_FUNCTION,
  wantsWorstOnly,
  worstOnlyArgs,
} from "./hold-rules";

describe("the hold numbers", () => {
  it("lets a hold go a minute after the route's 300 second ceiling", () => {
    // src/app/api/v1/anthropic/[...path]/route.ts sets maxDuration to 300.
    assert.equal(HOLD_SECONDS, 300 + 60);
  });

  it("bounds the overrun at $5 and the calls in flight at 128", () => {
    assert.equal(OVERRUN_MICROS, 5_000_000);
    assert.equal(MAX_LIVE_HOLDS, 128);
  });

  it("asks for 10 s on a pending refusal and 2 s on a concurrency one", () => {
    assert.equal(PENDING_RETRY_SECONDS, 10);
    assert.equal(CONCURRENCY_RETRY_SECONDS, 2);
  });
});

describe("reserveArgs", () => {
  it("sends the worst case, the expected cost, the time and both bounds", () => {
    assert.deepEqual(reserveArgs("u1", { worstMicros: 260_000.2, expectedMicros: 87_000.4 }, { batch: false }), {
      p_user: "u1",
      p_amount: 260_001,
      p_ttl_seconds: 360,
      p_batch: false,
      p_expected: 87_001,
      p_overrun: 5_000_000,
      p_max_live: 128,
    });
  });

  it("never sends an expected cost above the worst case or below 0", () => {
    assert.equal(reserveArgs("u1", { worstMicros: 100, expectedMicros: 1_000 }, { batch: false }).p_expected, 100);
    assert.equal(reserveArgs("u1", { worstMicros: 100, expectedMicros: -5 }, { batch: false }).p_expected, 0);
    assert.equal(reserveArgs("u1", { worstMicros: -5, expectedMicros: -5 }, { batch: false }).p_amount, 0);
  });

  it("holds a batch at its worst case", () => {
    assert.equal(reserveArgs("u1", { worstMicros: 40_000, expectedMicros: 1 }, { batch: true }).p_expected, 40_000);
  });
});

describe("readReservation", () => {
  it("reads a hold, a pending wait, a concurrency wait and each spent limit", () => {
    assert.deepEqual(readReservation([{ hold_id: "h1", refused: null }]), { ok: true, holdId: "h1" });
    assert.deepEqual(readReservation({ hold_id: "h2", refused: null }), { ok: true, holdId: "h2" });
    assert.deepEqual(readReservation([{ hold_id: null, refused: "pending" }]), { ok: false, refused: "pending" });
    assert.deepEqual(readReservation([{ hold_id: null, refused: "concurrency" }]), { ok: false, refused: "concurrency" });
    for (const limit of ["lifetime", "first_build", "monthly", "daily"] as const) {
      assert.deepEqual(readReservation([{ hold_id: null, refused: limit }]), { ok: false, refused: limit });
    }
  });

  it("reads anything else as the month, as before", () => {
    assert.deepEqual(readReservation([]), { ok: false, refused: "monthly" });
    assert.deepEqual(readReservation(null), { ok: false, refused: "monthly" });
    assert.deepEqual(readReservation([{ hold_id: null, refused: "weird" }]), { ok: false, refused: "monthly" });
  });

  it("falls back on PostgREST's unknown function code", () => {
    assert.equal(UNKNOWN_FUNCTION, "PGRST202");
    assert.equal(wantsWorstOnly({ code: "PGRST202" }), true);
  });

  it("does not fall back on any other error, or none", () => {
    assert.equal(wantsWorstOnly(null), false);
    assert.equal(wantsWorstOnly(undefined), false);
    assert.equal(wantsWorstOnly({ code: "PGRST203" }), false);
    assert.equal(wantsWorstOnly({ code: "57014" }), false);
    assert.equal(wantsWorstOnly({}), false);
  });

  it("asks the four argument reserve_spend for the worst case alone", () => {
    const message = reserveArgs("u1", { worstMicros: 260_000, expectedMicros: 87_000 }, { batch: false });
    assert.deepEqual(worstOnlyArgs(message), { p_user: "u1", p_amount: 260_000, p_ttl_seconds: HOLD_SECONDS, p_batch: false });
    const batch = reserveArgs("u2", { worstMicros: 40_000, expectedMicros: 1 }, { batch: true });
    assert.deepEqual(worstOnlyArgs(batch), { p_user: "u2", p_amount: 40_000, p_ttl_seconds: HOLD_SECONDS, p_batch: true });
  });
});

describe("what a build fits at once", () => {
  // The same rules as reserve_spend, with nothing spent yet, for calls all alike: the expected costs under
  // the limit, the worst cases under the limit and the overrun, and, since migration 20261203200000_spend_cap,
  // the worst cases under the $10 monthly ceiling with no overrun at all.
  const CEILING = 10_000_000;
  const fits = (worst: number, expected: number, limit: number) => {
    let n = 0;
    while (n < MAX_LIVE_HOLDS && (n + 1) * expected <= limit && (n + 1) * worst <= limit + OVERRUN_MICROS && (n + 1) * worst <= CEILING) n += 1;
    return n;
  };
  // A Sonnet extraction: about 20k tokens of prompt.
  const call = (maxTokens: number) => ({ model: "claude-sonnet-5-5", max_tokens: maxTokens, messages: [{ role: "user", content: "word ".repeat(16_000) }] });

  it("fits 27 Sonnet calls at 16,000 max_tokens in the $10 first build: the ceiling holds every worst case whole", () => {
    // The worst case counts a token a byte, so about $0.36 a call; the expected cost alone would fit more than 100.
    const c = call(16_000);
    assert.ok(Math.floor(CEILING / expectedCaseMicros(c, "direct")) > 100);
    assert.equal(fits(worstCaseMicros(c, "direct"), expectedCaseMicros(c, "direct"), 10_000_000), 27);
  });

  it("fits 35 at 8,192 max_tokens", () => {
    const c = call(8_192);
    assert.equal(fits(worstCaseMicros(c, "direct"), expectedCaseMicros(c, "direct"), 10_000_000), 35);
  });

  it("fits the live holds cap of Haiku calls at once", () => {
    const c = { ...call(4_096), model: "claude-haiku-5-5" };
    assert.equal(fits(worstCaseMicros(c, "direct"), expectedCaseMicros(c, "direct"), 10_000_000), MAX_LIVE_HOLDS);
  });
});

describe("holdOutcome", () => {
  it("lets a hold go only once the call's cost is known", () => {
    // Anthropic answered an error, which it does not bill, or the batch was cancelled because it could not be stored.
    assert.equal(holdOutcome("upstream_error"), "release");
    assert.equal(holdOutcome("not_stored"), "release");
    // settle_call recorded the cost, or store_batch stored the batch's reservation, and let the hold go in the same transaction.
    assert.equal(holdOutcome("settled"), "none");
    assert.equal(holdOutcome("stored", { batch: true }), "none");
  });

  it("keeps the hold to run out when the cost may have been billed and was not recorded", () => {
    for (const event of ["aborted", "timeout", "unreachable", "read_failed", "record_failed"] as const) {
      assert.equal(holdOutcome(event), "keep", event);
    }
  });

  it("lets the hold of a call that never reached Anthropic go", () => {
    assert.equal(holdOutcome("unsent"), "release");
    assert.equal(holdOutcome("unsent", { batch: true }), "release");
  });

  it("lets a batch create's hold go when the forward failed, and keeps it only when the answer could not be read", () => {
    // A batch Anthropic may hold but the proxy never stored cannot be read by anyone, so nothing is gained by it.
    for (const event of ["unreachable", "aborted", "timeout"] as const) assert.equal(holdOutcome(event, { batch: true }), "release", event);
    assert.equal(holdOutcome("read_failed", { batch: true }), "keep");
  });
});

describe("letHoldGo", () => {
  const steps = (removes: boolean[], zeroes: boolean[]) => {
    const calls: string[] = [];
    return {
      calls,
      remove: async () => {
        calls.push("remove");
        const ok = removes.shift();
        if (ok === undefined) throw new Error("down");
        return ok;
      },
      zero: async () => {
        calls.push("zero");
        const ok = zeroes.shift();
        if (ok === undefined) throw new Error("down");
        return ok;
      },
    };
  };

  it("deletes the hold once when it can", async () => {
    const s = steps([true], []);
    assert.equal(await letHoldGo(s), true);
    assert.deepEqual(s.calls, ["remove"]);
  });

  it("sets its charge to nothing when the delete fails, so a hold left behind is never charged", async () => {
    const s = steps([false, false], [true]);
    assert.equal(await letHoldGo(s), true);
    assert.deepEqual(s.calls, ["remove", "zero", "remove"]);
  });

  it("tries the delete again after the charge, and answers false only when every write failed", async () => {
    const thrown = steps([], []);
    assert.equal(await letHoldGo(thrown), false);
    assert.deepEqual(thrown.calls, ["remove", "zero", "remove"]);
    const late = steps([false, true], [false]);
    assert.equal(await letHoldGo(late), true);
  });
});

describe("settleArgs", () => {
  const tokens = { input: 1000, output: 400, cacheRead: 2000, cacheWrite: 0 };

  it("carries the hold and one row per model, as settle_call takes them", () => {
    const args = settleArgs({ userId: "u1", deviceId: "d1" }, "h1", "message", [
      { model: "claude-opus-5-5", tokens: { ...tokens, output: 10 }, costMicros: 4200 },
      { model: "claude-sonnet-5-5", tokens, costMicros: 6200 },
    ], { status: 200, durationMs: 1234.6, requestId: "r".repeat(200) });
    assert.deepEqual(args, {
      p_hold: "h1",
      p_user: "u1",
      p_device: "d1",
      p_kind: "message",
      p_rows: [
        { model: "claude-opus-5-5", input: 1000, output: 10, cacheWrite: 0, cacheRead: 2000, costMicros: 4200 },
        { model: "claude-sonnet-5-5", input: 1000, output: 400, cacheWrite: 0, cacheRead: 2000, costMicros: 6200 },
      ],
      p_status: 200,
      p_duration_ms: 1235,
      p_request_id: "r".repeat(120),
    });
  });

  it("sends no hold for a call that has none, and null for a model the answer did not name", () => {
    const args = settleArgs({ userId: "u1", deviceId: "d1" }, null, "count_tokens", [{ model: "", tokens, costMicros: 0 }], { status: 200, durationMs: -5, requestId: null });
    assert.equal(args.p_hold, null);
    assert.equal(args.p_rows[0]?.model, null);
    assert.equal(args.p_duration_ms, 0);
    assert.equal(args.p_request_id, null);
  });
});

describe("the site's first build budget", () => {
  it("reads reserve_spend's site_budget refusal as its own", () => {
    assert.deepEqual(readReservation([{ hold_id: null, refused: "site_budget" }]), { ok: false, refused: "site_budget" });
  });
});

describe("keptCharge", () => {
  // A Sonnet call: about $0.087 expected and $0.26 at worst. Sonnet output is $10 a million, 10 micro dollars a token.
  const call = { model: "claude-sonnet-5-5", worstMicros: 260_000, expectedMicros: 87_000 };

  it("charges a call the proxy cut, or one whose fate is unknown, its worst case when its hold runs out", () => {
    assert.equal(keptCharge("timeout", { ...call, elapsedMs: 285_000 }), null);
    assert.equal(keptCharge("record_failed", { ...call, elapsedMs: 5_000 }), null);
  });

  it("charges a call that ended early its worst case, since what Anthropic billed for it is not known", () => {
    // A caller could drop the connection a second in and have the hold charged a few cents while Anthropic
    // billed the whole run, which let an account pass the monthly ceiling. Held calls are now seen through
    // their caller going, and any other early end counts its worst case.
    assert.equal(keptCharge("aborted", { ...call, elapsedMs: 1_000 }), null);
    assert.equal(keptCharge("read_failed", { ...call, elapsedMs: 0 }), null);
    assert.equal(keptCharge("unreachable", { ...call, elapsedMs: 1_500 }), null);
  });

  it("charges a known cost that could not be recorded at that cost", () => {
    assert.equal(keptCharge("record_failed", { ...call, elapsedMs: 5_000, knownMicros: 91_234 }), 91_234);
  });

  it("is only asked for holds that are kept", () => {
    for (const event of ["settled", "upstream_error", "stored", "not_stored", "unsent"] as const) assert.equal(keptCharge(event, { ...call, elapsedMs: 1 }), null);
  });

  it("charges nothing for a call that never reached Anthropic", () => {
    // A refused connection or a name that did not resolve: Anthropic never had the request.
    assert.equal(holdOutcome("unsent"), "release");
    assert.equal(keptCharge("unsent", { ...call, elapsedMs: 30 }), null);
  });

  it("charges a batch create only when its answer came and could not be read", () => {
    // 200 Sonnet entries at 16,000 max_tokens: about $16 at worst, held whole.
    const batch = { model: null, worstMicros: 16_000_000, expectedMicros: 16_000_000, batch: true };
    for (const event of ["unreachable", "aborted", "timeout", "unsent"] as const) assert.equal(keptCharge(event, { ...batch, elapsedMs: 2_000 }), null, event);
    // Kept on a failed read, and charged its worst case (null leaves the hold's own amount).
    assert.equal(holdOutcome("read_failed", { batch: true }), "keep");
    assert.equal(keptCharge("read_failed", { ...batch, elapsedMs: 2_000 }), null);
  });
});

describe("a keyed call's hold", () => {
  it("is seen through when its caller aborts, so it settles when Anthropic answers and is never kept to run out", async () => {
    const caller = new AbortController();
    const cut = cutSignal(followedSignal(caller.signal, { keyed: true }), { seenThrough: false, ms: 20 });
    caller.abort();
    // The caller going ends nothing: the call answers, settle_call lets the hold go ("settled" keeps nothing).
    assert.equal(cut.signal?.aborted, false);
    assert.equal(holdOutcome("settled"), "none");
    // Today a caller abort keeps the hold to run out and charges it, and the rerun pays again.
    assert.equal(holdOutcome("aborted"), "keep");
    // The proxy's own cut still ends a keyed call that runs too long.
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(cut.signal?.aborted, true);
    assert.equal(cut.reason(), "timeout");
  });

  it("sees an unkeyed call that holds spend through its caller going too, and still cuts it at the proxy's limit", async () => {
    const caller = new AbortController();
    const cut = cutSignal(followedSignal(caller.signal, { keyed: false, held: true }), { seenThrough: false, ms: 20 });
    caller.abort();
    assert.equal(cut.signal?.aborted, false);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(cut.signal?.aborted, true);
    assert.equal(cut.reason(), "timeout");
  });

  it("leaves a call that holds nothing following its caller, as before", () => {
    const caller = new AbortController();
    const cut = cutSignal(followedSignal(caller.signal, { keyed: false, held: false }), { seenThrough: false, ms: 60_000 });
    caller.abort();
    assert.equal(cut.signal?.aborted, true);
    assert.equal(cut.reason(), "aborted");
  });
});

describe("the monthly ceiling's refusals", () => {
  it("reads reserve_spend's ceiling as its own refusal", async () => {
    const { readReservation } = await import("./hold-rules");
    assert.deepEqual(readReservation([{ hold_id: null, refused: "ceiling" }]), { ok: false, refused: "ceiling" });
  });

  it("reads the trigger's error as the refusal it names, and nothing else", async () => {
    const { capRefusal } = await import("./hold-rules");
    assert.deepEqual(capRefusal({ code: "P0001", message: "spend_cap: ceiling" }), { ok: false, refused: "ceiling" });
    assert.deepEqual(capRefusal({ code: "P0001", message: "spend_cap: pending" }), { ok: false, refused: "pending" });
    assert.deepEqual(capRefusal({ code: "P0001", message: "spend_cap: monthly" }), { ok: false, refused: "monthly" });
    assert.equal(capRefusal({ code: "P0001", message: "something else" }), null);
    assert.equal(capRefusal({ code: "XX000", message: "spend_cap: ceiling" }), null);
    assert.equal(capRefusal(null), null);
  });
});
