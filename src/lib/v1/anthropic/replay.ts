import { anthropicError } from "./errors";

/**
 * Keyed message calls (docs/accounts.md 8.4, W2-RESUME-CLOUD part A). A v4
 * extension sends two headers on each message call:
 *
 * - `x-coere-call-key`: an HMAC of the job, its tries and the body under a
 *   secret only the device holds. The same try of the same job sends the
 *   same key again after Chrome closes, the laptop sleeps or the network
 *   drops; a counted retry sends a new one.
 * - `x-coere-call-seal`: a second HMAC, the key that seals the answer.
 *
 * A keyed call is seen through when its caller goes: it runs to its answer,
 * is settled once as any call is, and its 2xx answer is sealed with
 * AES-256-GCM under the seal key and kept 24 hours in call_replay. The seal
 * key is never stored, logged or sent to Anthropic (headers.ts forwards
 * neither header), so coere.ai keeps only bytes it cannot read. A rerun
 * with the same key and body gets the stored answer back, unsealed with
 * the key it brings, with no hold, no charge and no call upstream, marked
 * `x-coere-replay: 1`. A key still running is waited for, then answered
 * with a 429 marked `replay-wait`, which the extension waits out with no
 * attempt and no cut to its calls in flight. A waiter whose key comes free
 * (the first call ended with no answer worth keeping) never forwards the
 * call itself: the route's time went on the wait, so it lets the row go and
 * answers the same 429, and the retry claims the key with the route's full
 * time. Anything else, a missing table included, falls back to today's
 * path.
 */

export const CALL_KEY_HEADER = "x-coere-call-key";
export const CALL_SEAL_HEADER = "x-coere-call-seal";
export const REPLAY_HEADER = "x-coere-replay";

/** How long a rerun waits for a key still running: well past most calls, under the route's 300 s. */
export const REPLAY_WAIT_MS = 240_000;
/** The first wait between looks at a running key, doubling to REPLAY_POLL_MAX_MS. */
export const REPLAY_POLL_MS = 1_000;
export const REPLAY_POLL_MAX_MS = 8_000;
/** The retry-after on a wait that ran out: the first call is still running. */
export const REPLAY_RETRY_SECONDS = 10;
/** The retry-after for a waiter whose key came free: its retry claims it at once. */
export const REPLAY_FREED_RETRY_SECONDS = 1;

/** The 429 for a rerun that waited on its key (limit-marker.ts `replay-wait`). */
export const replayWaitAnswer = (retryAfter: number = REPLAY_RETRY_SECONDS): Response =>
  anthropicError("rate_limited", { retryAfter, source: "replay-wait" });

/** Both headers are 32 byte HMACs in base64url, no padding. */
const KEY_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export interface CallKey {
  key: string;
  seal: string;
}

/** The two headers, or null when either is missing or not an HMAC's shape: the call goes as an unkeyed one. */
export function readCallKey(headers: Headers): CallKey | null {
  const key = headers.get(CALL_KEY_HEADER);
  const seal = headers.get(CALL_SEAL_HEADER);
  if (!key || !seal || !KEY_SHAPE.test(key) || !KEY_SHAPE.test(seal) || key === seal) return null;
  return { key, seal };
}

function fromBase64url(text: string): Uint8Array {
  return new Uint8Array(Buffer.from(text, "base64url"));
}

export async function bodySha256(body: Uint8Array | null): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", (body ?? new Uint8Array()).slice()));
  return Buffer.from(d).toString("hex");
}

/** What a stored answer holds once unsealed: the status, the two headers the runtime reads, the body. */
export interface StoredAnswer {
  status: number;
  contentType: string | null;
  requestId: string | null;
  body: string;
}

const NONCE_BYTES = 12;

async function aesKey(seal: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", fromBase64url(seal).slice(), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

/** The answer sealed under the seal key: a 12 byte nonce, then the AES-256-GCM cipher text and tag. */
export async function sealAnswer(seal: string, answer: StoredAnswer): Promise<Uint8Array> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const plain = new TextEncoder().encode(JSON.stringify(answer));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, await aesKey(seal), plain));
  const out = new Uint8Array(NONCE_BYTES + cipher.byteLength);
  out.set(nonce, 0);
  out.set(cipher, NONCE_BYTES);
  return out;
}

/** The stored answer, or null when the seal key does not open it or it is not one. */
export async function unsealAnswer(seal: string, sealed: Uint8Array): Promise<StoredAnswer | null> {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: sealed.slice(0, NONCE_BYTES) },
      await aesKey(seal),
      sealed.slice(NONCE_BYTES),
    );
    const a = JSON.parse(new TextDecoder().decode(plain)) as Partial<StoredAnswer>;
    if (typeof a.status !== "number" || typeof a.body !== "string") return null;
    return { status: a.status, contentType: a.contentType ?? null, requestId: a.requestId ?? null, body: a.body };
  } catch {
    return null;
  }
}

/** The stored answer as the proxy would have sent it, marked as a replay. */
export function replayResponse(a: StoredAnswer): Response {
  const headers = new Headers({ "cache-control": "no-store", "x-robots-tag": "noindex", [REPLAY_HEADER]: "1" });
  if (a.contentType) headers.set("content-type", a.contentType);
  if (a.requestId) headers.set("request-id", a.requestId);
  return new Response(a.body, { status: a.status, headers });
}

/**
 * One call's row: the account, the device, the key and the body's SHA-256.
 * `deviceId` is null for a call thin v4's cloud made for the account with
 * the service credential; its rows live in cloud_call_replay, keyed by the
 * account, since the cloud's steps have no device and a later step must
 * find what an earlier one began.
 */
export interface ReplayRow {
  userId: string;
  deviceId: string | null;
  key: string;
  bodySha: string;
}

/**
 * What call_replay_begin answered: `new` (this call now owns a running
 * row), `running`, `done` with the sealed answer, `mismatch` (the key is
 * known with another body), or `unavailable` (the table or function is
 * not there yet, or the read failed).
 */
export type Begin =
  | { state: "new" }
  | { state: "running" }
  | { state: "done"; sealed: Uint8Array }
  | { state: "mismatch" }
  | { state: "unavailable" };

export interface ReplayStore {
  begin(row: ReplayRow): Promise<Begin>;
  /** Stores the sealed answer on the running row. False when it did not land. */
  done(row: ReplayRow, sealed: Uint8Array): Promise<boolean>;
  /** The call ended with no answer worth keeping: its running row goes, so a rerun calls again. */
  drop(row: ReplayRow): Promise<void>;
}

/** A running row this call owns until it ends. */
export interface ReplayClaim {
  /** The call answered: a 2xx that was settled is sealed and kept, anything else lets the row go. */
  finish(res: Response, settled: boolean): Promise<void>;
  drop(): Promise<void>;
}

export type ReplayOpen = { kind: "answer"; res: Response } | { kind: "claimed"; claim: ReplayClaim } | { kind: "none" };

export interface ReplayTiming {
  sleep(ms: number): Promise<void>;
  now(): number;
  waitMs?: number;
}

const realTiming: ReplayTiming = {
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
};

function claimOf(store: ReplayStore, row: ReplayRow, seal: string): ReplayClaim {
  let ended = false;
  const drop = async () => {
    if (ended) return;
    ended = true;
    await store.drop(row).catch(() => {});
  };
  return {
    async finish(res, settled) {
      if (ended) return;
      if (!settled || res.status < 200 || res.status >= 300) return drop();
      ended = true;
      try {
        const body = await res.clone().text();
        const sealed = await sealAnswer(seal, {
          status: res.status,
          contentType: res.headers.get("content-type"),
          requestId: res.headers.get("request-id"),
          body,
        });
        if (!(await store.done(row, sealed))) await store.drop(row).catch(() => {});
      } catch {
        console.error("call replay not stored");
        await store.drop(row).catch(() => {});
      }
    },
    drop,
  };
}

/**
 * The first step of a keyed call, before any hold is taken: the stored
 * answer, the `replay-wait` 429 after a wait on a running key, a claim on a
 * new running row, or `none` for today's path. Only a call that has not
 * waited claims a row, so a forward always has the route's full time
 * (c-rc-1): one that waited and then finds its key free lets the row go
 * again and answers the 429. Never throws.
 */
export async function openReplay(store: ReplayStore, row: ReplayRow, seal: string, timing: ReplayTiming = realTiming): Promise<ReplayOpen> {
  const until = timing.now() + (timing.waitMs ?? REPLAY_WAIT_MS);
  let pause = REPLAY_POLL_MS;
  let waited = false;
  for (;;) {
    let begun: Begin;
    try {
      begun = await store.begin(row);
    } catch {
      begun = { state: "unavailable" };
    }
    if (begun.state === "new" && waited) {
      await store.drop(row).catch(() => {});
      return { kind: "answer", res: replayWaitAnswer(REPLAY_FREED_RETRY_SECONDS) };
    }
    if (begun.state === "new") return { kind: "claimed", claim: claimOf(store, row, seal) };
    if (begun.state === "done") {
      const answer = await unsealAnswer(seal, begun.sealed);
      // A seal that does not open is not this device's answer: the call goes as an unkeyed one.
      return answer ? { kind: "answer", res: replayResponse(answer) } : { kind: "none" };
    }
    if (begun.state !== "running") return { kind: "none" };
    const left = until - timing.now();
    if (left <= 0) return { kind: "answer", res: replayWaitAnswer() };
    waited = true;
    await timing.sleep(Math.min(pause, left));
    pause = Math.min(REPLAY_POLL_MAX_MS, pause * 2);
  }
}

/** The client the store needs: PostgREST's rpc, as the Supabase client has it. */
export interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
}

/** bytea goes to PostgREST as `\x` and hex, and comes back the same way. */
export const byteaIn = (bytes: Uint8Array): string => `\\x${Buffer.from(bytes).toString("hex")}`;
export function byteaOut(value: unknown): Uint8Array | null {
  if (typeof value !== "string" || !value.startsWith("\\x")) return null;
  return new Uint8Array(Buffer.from(value.slice(2), "hex"));
}

const rowArgs = (row: ReplayRow) => (row.deviceId === null ? { p_user: row.userId, p_key: row.key } : { p_user: row.userId, p_device: row.deviceId, p_key: row.key });

/** The function for one step: call_replay's for a device, cloud_call_replay's (migration 17, T11) for the cloud. */
export const replayFn = (row: ReplayRow, step: "begin" | "done" | "drop"): string => `${row.deviceId === null ? "cloud_call_replay" : "call_replay"}_${step}`;

/** The call_replay functions of migration 20261126000000_call_replay. Any error reads as `unavailable` or a failed write. */
export function replayStoreOf(client: () => RpcClient): ReplayStore {
  return {
    async begin(row) {
      const { data, error } = await client().rpc(replayFn(row, "begin"), { ...rowArgs(row), p_body: row.bodySha });
      if (error) {
        console.error("call_replay_begin failed", error.code);
        return { state: "unavailable" };
      }
      const r = (Array.isArray(data) ? data[0] : data) as { state?: unknown; sealed?: unknown } | null | undefined;
      if (r?.state === "new" || r?.state === "running" || r?.state === "mismatch") return { state: r.state };
      if (r?.state === "done") {
        const sealed = byteaOut(r.sealed);
        return sealed ? { state: "done", sealed } : { state: "unavailable" };
      }
      return { state: "unavailable" };
    },
    async done(row, sealed) {
      const { error } = await client().rpc(replayFn(row, "done"), { ...rowArgs(row), p_sealed: byteaIn(sealed) });
      if (error) console.error("call_replay_done failed", error.code);
      return !error;
    },
    async drop(row) {
      const { error } = await client().rpc(replayFn(row, "drop"), rowArgs(row));
      if (error) console.error("call_replay_drop failed", error.code);
    },
  };
}
