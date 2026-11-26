import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { followedSignal } from "../hold-rules";
import { upstreamHeaders } from "./headers";
import {
  byteaIn,
  byteaOut,
  CALL_KEY_HEADER,
  CALL_SEAL_HEADER,
  openReplay,
  readCallKey,
  REPLAY_HEADER,
  replayStoreOf,
  sealAnswer,
  unsealAnswer,
  type Begin,
  type ReplayRow,
  type ReplayStore,
} from "./replay";
import { cutLeftMs, cutSignal, UPSTREAM_CUT_MS } from "./upstream-cut";

/**
 * Keyed message calls (W2-RESUME-CLOUD part A). The store below keeps the
 * same rules as call_replay_begin, _done and _drop (scripts/db/checks-replay.mjs
 * proves the SQL), and `proxy` runs the same steps in the same order as
 * proxy.ts: the replay look before any hold, the hold, the forward with the
 * signal followedSignal picks, the settle, then the seal.
 */

const KEY = "k".repeat(43);
const SEAL = Buffer.alloc(32, 5).toString("base64url");
const OTHER_SEAL = Buffer.alloc(32, 6).toString("base64url");

function memoryStore() {
  const rows = new Map<string, { bodySha: string; userId: string; state: "running" | "done"; sealed: Uint8Array | null }>();
  const id = (r: ReplayRow) => `${r.deviceId}|${r.key}`;
  const store: ReplayStore & { rows: typeof rows } = {
    rows,
    async begin(r): Promise<Begin> {
      const row = rows.get(id(r));
      if (!row) {
        rows.set(id(r), { bodySha: r.bodySha, userId: r.userId, state: "running", sealed: null });
        return { state: "new" };
      }
      if (row.bodySha !== r.bodySha || row.userId !== r.userId) return { state: "mismatch" };
      return row.state === "done" && row.sealed ? { state: "done", sealed: row.sealed } : { state: "running" };
    },
    async done(r, sealed) {
      const row = rows.get(id(r));
      if (!row || row.state !== "running") return false;
      rows.set(id(r), { ...row, state: "done", sealed });
      return true;
    },
    async drop(r) {
      if (rows.get(id(r))?.state === "running") rows.delete(id(r));
    },
  };
  return store;
}

const answerBody = JSON.stringify({ id: "msg_1", type: "message", content: [{ type: "text", text: "fake" }], usage: { input_tokens: 10, output_tokens: 5 } });

/** The proxy's steps for one message call, with its money counted. */
function proxyWorld(store: ReplayStore) {
  const books = { holds: 0, live: 0, charges: 0, upstream: 0, upstreamHeaders: [] as Headers[] };
  async function call(req: { headers: Headers; body: string; signal: AbortSignal }, upstream: (signal: AbortSignal) => Promise<Response>) {
    const callKey = readCallKey(req.headers);
    const row = { userId: "u1", deviceId: "d1", key: callKey?.key ?? "", bodySha: Buffer.from(req.body).toString("hex").padEnd(64, "0").slice(0, 64) };
    let claim = null;
    if (callKey) {
      const opened = await openReplay(store, row, callKey.seal, { sleep: async () => {}, now: Date.now, waitMs: 0 });
      if (opened.kind === "answer") return opened.res;
      if (opened.kind === "claimed") claim = opened.claim;
    }
    try {
      books.holds++;
      books.live++;
      let settled = false;
      try {
        const cut = cutSignal(followedSignal(req.signal, { keyed: claim !== null }), { seenThrough: false, ms: 60_000 });
        books.upstream++;
        books.upstreamHeaders.push(upstreamHeaders(req.headers, { apiKey: "sk-ant-site", beta: null }));
        const res = await upstream(cut.signal ?? new AbortController().signal);
        books.charges++;
        settled = true;
        await claim?.finish(res, settled);
        return res;
      } finally {
        // A settled call lets its hold go in settle_call; a cut one keeps it to run out (holdOutcome).
        if (settled) books.live--;
      }
    } finally {
      await claim?.drop();
    }
  }
  return { books, call };
}

const keyedHeaders = (seal = SEAL) => new Headers({ [CALL_KEY_HEADER]: KEY, [CALL_SEAL_HEADER]: seal, "anthropic-version": "2023-06-01", "content-type": "application/json" });

/** An upstream that answers after the caller may have gone, unless the signal it follows ends it first. */
const slowUpstream = (gone: () => void) => async (signal: AbortSignal) => {
  gone();
  await new Promise((resolve) => setTimeout(resolve, 5));
  if (signal.aborted) throw new Error("aborted");
  return new Response(answerBody, { status: 200, headers: { "content-type": "application/json", "request-id": "req_1" } });
};

describe("keyed message calls", () => {
  it("sees a keyed call through when its caller aborts, settles it once, and seals and stores its answer", async () => {
    const store = memoryStore();
    const world = proxyWorld(store);
    const caller = new AbortController();
    const res = await world.call({ headers: keyedHeaders(), body: "body-1", signal: caller.signal }, slowUpstream(() => caller.abort()));
    assert.equal(res.status, 200);
    assert.deepEqual([world.books.upstream, world.books.charges, world.books.live], [1, 1, 0]);
    const row = [...store.rows.values()][0];
    assert.equal(row?.state, "done");
    // Sealed: the stored bytes hold no part of the answer in clear.
    assert.equal(Buffer.from(row?.sealed ?? []).includes(Buffer.from("fake")), false);
  });

  it("answers the same key and body with the stored bytes, with no hold, no charge and no upstream call", async () => {
    const store = memoryStore();
    const world = proxyWorld(store);
    await world.call({ headers: keyedHeaders(), body: "body-1", signal: new AbortController().signal }, slowUpstream(() => {}));
    const again = await world.call({ headers: keyedHeaders(), body: "body-1", signal: new AbortController().signal }, slowUpstream(() => {}));
    assert.equal(again.status, 200);
    assert.equal(again.headers.get(REPLAY_HEADER), "1");
    assert.equal(again.headers.get("request-id"), "req_1");
    assert.equal(again.headers.get("content-type"), "application/json");
    assert.equal(await again.text(), answerBody);
    assert.deepEqual([world.books.holds, world.books.charges, world.books.upstream], [1, 1, 1]);
  });

  it("treats a different body under the same key as a new, unkeyed call", async () => {
    const store = memoryStore();
    const world = proxyWorld(store);
    await world.call({ headers: keyedHeaders(), body: "body-1", signal: new AbortController().signal }, slowUpstream(() => {}));
    const other = await world.call({ headers: keyedHeaders(), body: "body-2", signal: new AbortController().signal }, slowUpstream(() => {}));
    assert.equal(other.headers.get(REPLAY_HEADER), null);
    assert.deepEqual([world.books.charges, world.books.upstream], [2, 2]);
  });

  it("waits on a key still running, then answers replay-wait, which the extension waits out with no attempt and no cap cut", async () => {
    const store = memoryStore();
    const row = { userId: "u1", deviceId: "d1", key: KEY, bodySha: "a".repeat(64) };
    assert.equal((await openReplay(store, row, SEAL)).kind, "claimed");
    let slept = 0;
    let clock = 0;
    const opened = await openReplay(store, row, SEAL, { sleep: async (ms) => void ((slept += ms), (clock += ms)), now: () => clock, waitMs: 20_000 });
    assert.equal(opened.kind, "answer");
    if (opened.kind !== "answer") return;
    assert.equal(opened.res.status, 429);
    assert.equal(opened.res.headers.get("x-coere-limit"), "replay-wait");
    assert.ok(Number(opened.res.headers.get("retry-after")) > 0);
    assert.equal(slept, 20_000);
  });

  it("never forwards for a waiter whose key comes free: it lets the row go and answers replay-wait, so the retry claims with the route's full time", async () => {
    const store = memoryStore();
    const row = { userId: "u1", deviceId: "d1", key: KEY, bodySha: "a".repeat(64) };
    const first = await openReplay(store, row, SEAL);
    if (first.kind !== "claimed") throw new Error("expected a claim");
    // The first call ends with no answer worth keeping (a 529, its own cut) while the rerun waits 200 s.
    let clock = 0;
    let looks = 0;
    const waiter = await openReplay(store, row, SEAL, {
      sleep: async (ms) => {
        clock += ms;
        if (++looks === 1) clock = 200_000;
        if (looks === 2) await first.claim.finish(new Response("{}", { status: 529 }), true);
      },
      now: () => clock,
    });
    assert.equal(waiter.kind, "answer");
    if (waiter.kind !== "answer") return;
    assert.equal(waiter.res.status, 429);
    assert.equal(waiter.res.headers.get("x-coere-limit"), "replay-wait");
    assert.equal(waiter.res.headers.get("retry-after"), "1");
    // The row the waiter found free is let go again, so nothing is left running for the stale reclaim.
    assert.equal(store.rows.size, 0);
    // The retry is a fresh request: it claims at once, and its forward gets the whole cut.
    const retry = await openReplay(store, row, SEAL, { sleep: async () => assert.fail("no wait"), now: () => 0 });
    assert.equal(retry.kind, "claimed");
    assert.equal(cutLeftMs(0), UPSTREAM_CUT_MS);
  });

  it("counts the forward's cut from the route's start, so nothing before it carries a call past the route's 300 s", () => {
    assert.equal(cutLeftMs(0), 285_000);
    assert.equal(cutLeftMs(200_000), 85_000);
    assert.equal(cutLeftMs(400_000), 1_000);
    assert.equal(cutLeftMs(-5), 285_000);
    for (const elapsed of [0, 10_000, 120_000, 240_000, 284_500]) assert.ok(elapsed + cutLeftMs(elapsed) <= Math.max(UPSTREAM_CUT_MS, elapsed + 1_000));
  });

  it("answers a waiter as soon as the running call stores its answer", async () => {
    const store = memoryStore();
    const row = { userId: "u1", deviceId: "d1", key: KEY, bodySha: "a".repeat(64) };
    const first = await openReplay(store, row, SEAL);
    assert.equal(first.kind, "claimed");
    let looks = 0;
    const opened = await openReplay(store, row, SEAL, {
      sleep: async () => {
        if (++looks === 2 && first.kind === "claimed") await first.claim.finish(new Response(answerBody, { status: 200 }), true);
      },
      now: () => 0,
    });
    assert.equal(opened.kind, "answer");
    if (opened.kind === "answer") assert.equal(await opened.res.text(), answerBody);
  });

  it("lets the row go for an answer that was not settled or not a 2xx, so a rerun calls again", async () => {
    for (const [status, settled] of [[200, false], [529, true], [400, true]] as const) {
      const store = memoryStore();
      const row = { userId: "u1", deviceId: "d1", key: KEY, bodySha: "a".repeat(64) };
      const opened = await openReplay(store, row, SEAL);
      if (opened.kind !== "claimed") throw new Error("expected a claim");
      await opened.claim.finish(new Response("{}", { status }), settled);
      assert.equal(store.rows.size, 0, `${status} ${settled}`);
      assert.equal((await openReplay(store, row, SEAL)).kind, "claimed");
    }
  });

  it("falls back to today's path when the table is missing or the read fails", async () => {
    const row = { userId: "u1", deviceId: "d1", key: KEY, bodySha: "a".repeat(64) };
    const missing = replayStoreOf(() => ({ rpc: async () => ({ data: null, error: { code: "42P01" } }) }));
    const errors: unknown[] = [];
    const log = console.error;
    console.error = (...a: unknown[]) => void errors.push(a);
    try {
      assert.deepEqual(await openReplay(missing, row, SEAL), { kind: "none" });
      const throwing: ReplayStore = { begin: async () => Promise.reject(new Error("down")), done: async () => false, drop: async () => {} };
      assert.deepEqual(await openReplay(throwing, row, SEAL), { kind: "none" });
    } finally {
      console.error = log;
    }
    // The log names the code only, never the key or the seal.
    assert.equal(JSON.stringify(errors).includes(KEY), false);
    assert.equal(JSON.stringify(errors).includes(SEAL), false);
  });

  it("goes as an unkeyed call when a stored answer does not open under the seal key brought", async () => {
    const store = memoryStore();
    const row = { userId: "u1", deviceId: "d1", key: KEY, bodySha: "a".repeat(64) };
    const opened = await openReplay(store, row, SEAL);
    if (opened.kind !== "claimed") throw new Error("expected a claim");
    await opened.claim.finish(new Response(answerBody, { status: 200 }), true);
    assert.deepEqual(await openReplay(store, row, OTHER_SEAL), { kind: "none" });
  });

  it("leaves an unkeyed call exactly as today: no key read, the caller's own signal followed", () => {
    assert.equal(readCallKey(new Headers()), null);
    assert.equal(readCallKey(new Headers({ [CALL_KEY_HEADER]: KEY })), null);
    assert.equal(readCallKey(new Headers({ [CALL_KEY_HEADER]: "short", [CALL_SEAL_HEADER]: SEAL })), null);
    assert.equal(readCallKey(new Headers({ [CALL_KEY_HEADER]: KEY, [CALL_SEAL_HEADER]: KEY })), null);
    const caller = new AbortController();
    assert.equal(followedSignal(caller.signal, { keyed: false }), caller.signal);
    const cut = cutSignal(followedSignal(caller.signal, { keyed: false }), { seenThrough: false, ms: 60_000 });
    caller.abort();
    assert.equal(cut.signal?.aborted, true);
    assert.equal(cut.reason(), "aborted");
  });

  it("never sends either header to Anthropic", async () => {
    const world = proxyWorld(memoryStore());
    await world.call({ headers: keyedHeaders(), body: "body-1", signal: new AbortController().signal }, slowUpstream(() => {}));
    const up = world.books.upstreamHeaders[0];
    assert.equal(up?.get(CALL_KEY_HEADER), null);
    assert.equal(up?.get(CALL_SEAL_HEADER), null);
    assert.equal([...(up?.values() ?? [])].some((v) => v.includes(SEAL) || v.includes(KEY)), false);
  });

  it("seals with AES-256-GCM under the seal key, and only that key opens it", async () => {
    const a = { status: 200, contentType: "application/json", requestId: "req_1", body: answerBody };
    const sealed = await sealAnswer(SEAL, a);
    assert.deepEqual(await unsealAnswer(SEAL, sealed), a);
    assert.equal(await unsealAnswer(OTHER_SEAL, sealed), null);
    const tampered = sealed.slice();
    tampered[20] = (tampered[20] ?? 0) ^ 1;
    assert.equal(await unsealAnswer(SEAL, tampered), null);
    // A fresh nonce each time.
    assert.notDeepEqual(await sealAnswer(SEAL, a), sealed);
  });

  it("passes bytea to PostgREST as hex and reads it back", () => {
    const bytes = Uint8Array.from([0, 1, 254, 255]);
    assert.equal(byteaIn(bytes), "\\x0001feff");
    assert.deepEqual(byteaOut(byteaIn(bytes)), bytes);
    assert.equal(byteaOut("0001"), null);
  });
});
