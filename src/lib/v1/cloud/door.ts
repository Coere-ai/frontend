import { addressOf } from "@/lib/security/address";
import { ipSubject, userSubject, type LimitAnswer, type LimitName } from "@/lib/security/limit-core";

import { readBody } from "../body";
import type { Account, DeviceAuth } from "../device-auth";
import { API_HEADERS, json } from "../http";
import { cloudLaneBucket, rateRetryAfter } from "../lanes";
import type { LimitResult } from "../limiter";
import { serviceSecretProblem, signService } from "../service-auth";
import { parseBearer } from "../token";
import { cloudProblem, type CloudProblemCode } from "./problems";
import { FLEET_SUBJECT, passedBound, READ_MARKS, readsBody } from "./reads";
import {
  CAPTURE_ROUTES,
  CLOUD_MAX_BODY_BYTES,
  CLOUD_ROUTES,
  cloudRouteOf,
  EXTENSION_VERSION_HEADER,
  IMPORT_ROUTES,
  RULES_SEQ_HEADER,
  UPDATE_ROUTES,
  type CloudRoute,
  type CloudRouteId,
} from "./routes";
import { belowMinVersion, bodyPlatform, OPEN_FLAGS, siteOn, type RulesSnapshot } from "./rules";
import { APP_SESSION_SECONDS, appCookie, newSessionToken, newTicket, readAppCookie, readTicketBody, secretSha } from "./tickets";

/**
 * The front door of thin v4's cloud routes (coere-v2 docs/design/v4-thin.md
 * 7.1, 11, 13.1). Every `/api/v1/cloud/*` request meets this first, in order:
 *
 * 1. The route, from the table (routes.ts). Anything else is a 404.
 * 2. `/rules` is answered here, from the cached signed document, and the
 *    tick passes to apps/cloud as sent, with its secret.
 * 3. The body, read under 4 MiB before anything parses it.
 * 4. `/app/session` trades a ticket for the frame cookie (tickets.ts).
 * 5. Who is calling: the device token, or for a page the `coere_app` cookie
 *    or the site's own session, from a page on this origin only. Then the
 *    account's state.
 * 6. The shared limits per address, per account a minute and a day, and the
 *    day's upload bytes, then the route's per device lane (lanes.ts).
 * 7. The minimum version (`x-coere-version`) and the rules' switches.
 * 8. `/app/ticket` is answered here. Every other call goes to apps/cloud
 *    signed with the service credential over the method, the path with its
 *    query, the account and the exact body, with no token and no cookie.
 *    A call that reads a chat body counts in the day's read marks beside
 *    it (reads.ts), which never refuse.
 *
 * The security events (doc 11): a refusal over a shared limit or a lane is
 * `cloud_rate_limited`, a read past a day's bound `cloud_bulk_read`, and a
 * device's second frame session from a new address `frame_session`.
 *
 * Every answer names the rules seq the door holds, unless apps/cloud named
 * one itself. Pure apart from what it is handed: live.ts gives the real
 * parts, the tests their own.
 */

/** Set on every forward; a request that carries it came round in a loop (COERE_CLOUD_ORIGIN pointing back here). */
export const HOP_HEADER = "x-coere-front-door";

/** The request headers apps/cloud gets, besides the two service headers. Never `authorization` or `cookie`. */
const FORWARD_HEADERS = ["content-type", "content-encoding", "accept", EXTENSION_VERSION_HEADER] as const;

/** The answer headers passed back from apps/cloud. */
const RELAY_HEADERS = ["content-type", "retry-after", RULES_SEQ_HEADER] as const;

/** The tick's body is a few ids. */
const TICK_MAX_BODY_BYTES = 64 * 1024;

export interface DoorDeps {
  now(): number;
  rules(): Promise<RulesSnapshot | null>;
  /** device_auth for the bearer token. */
  device(req: Request): Promise<DeviceAuth>;
  /** cloud_service_account: the account with no device, or null when there is none. */
  account(userId: string): Promise<Account | null | "unavailable">;
  /** cloud_app_session for a cookie's SHA-256. */
  appSession(sha: string): Promise<{ userId: string; deviceId: string } | null | "unavailable">;
  /** The signed in person of this site's own session, or null. */
  sessionUser(): Promise<string | null>;
  /** cloud_issue_ticket: when the ticket ends, or null when the device is gone. */
  issueTicket(deviceId: string, sha: string): Promise<string | null | "unavailable">;
  /** cloud_redeem_ticket: the session's end, or null when the ticket is spent, late or its device revoked. */
  redeemTicket(ticketSha: string, sessionSha: string): Promise<{ userId: string; deviceId: string; expiresAt: string } | null | "unavailable">;
  /** The shared limiter (src/lib/security/limit.ts). */
  shared(name: LimitName, subject: string, cost?: number): Promise<LimitAnswer>;
  /** The per minute lanes in this instance's memory (limiter.ts). */
  lane(key: string, limit: number): LimitResult;
  /** fetch, to apps/cloud. */
  upstream(url: string, init: RequestInit): Promise<Response>;
  /** apps/cloud's origin (COERE_CLOUD_ORIGIN), or null when unset. */
  cloudOrigin: string | null;
  /** COERE_SERVICE_SECRET's bytes, or null when unset. */
  secret: Buffer | null;
  /** A security event, written at most once a minute per `key`. */
  note(key: string, kind: DoorNoteKind, o: { userId?: string | null; orgId?: string | null; headers: Headers; reason: string }): void;
  /**
   * A ticket just became the session with this SHA-256: stamp where it came
   * from, and write `frame_session` when the device's other live sessions
   * all came from elsewhere (cloud_frame_session_note). Never waits.
   */
  frameSession(sessionSha: string, userId: string, headers: Headers): void;
  /**
   * The door could not reach apps/cloud and answers 503: one line for the
   * log, with no secret, token or body in it. Left out in tests.
   */
  fault?(kind: DoorFault, detail?: string): void;
}

/** Why a call that passed every check still answered 503. */
export type DoorFault = "no_cloud" | "no_secret" | "upstream_threw" | "upstream_redirect";

/**
 * The log line for a door fault, at most once a minute per kind. No secret,
 * token or body: the secret's problem is named in words, never shown.
 */
export function doorFaultLine(kind: DoorFault, detail: string | undefined, env: Readonly<Record<string, string | undefined>> = process.env): string {
  const cut = (detail ?? "").replace(/\s+/g, " ").slice(0, 200);
  switch (kind) {
    case "no_secret":
      return `cloud front door: COERE_SERVICE_SECRET ${serviceSecretProblem(env.COERE_SERVICE_SECRET) ?? "was refused"}; every forwarded call answers 503`;
    case "no_cloud":
      return "cloud front door: no apps/cloud (vendor/coere-cloud/cloud.mjs is missing and COERE_CLOUD_ORIGIN is unset); every forwarded call answers 503";
    case "upstream_threw":
      return `cloud front door: apps/cloud threw (${cut || "no message"}); answered 503`;
    case "upstream_redirect":
      return `cloud front door: apps/cloud answered a redirect (${cut}); answered 503`;
  }
}


/** The kinds the door writes. */
export type DoorNoteKind = "cloud_rate_limited" | "cloud_bulk_read" | "token_rejected";

interface Caller {
  userId: string;
  deviceId: string | null;
  account: Account;
  via: "device" | "page";
}

type Who = { ok: true; caller: Caller } | { ok: false; code: CloudProblemCode };

export async function cloudDoor(req: Request, d: DoorDeps): Promise<Response> {
  const url = new URL(req.url);
  if (req.headers.get(HOP_HEADER) !== null) return cloudProblem("unavailable");
  const rules = await d.rules();
  const seq = rules?.seq ?? null;
  const fail = (code: CloudProblemCode, retryAfter?: number) => cloudProblem(code, { seq, retryAfter });

  const id = cloudRouteOf(req.method, url.pathname);
  if (!id) return fail("not_found");
  if (id === "rules") return rulesAnswer(rules);
  if (id === "buildTick") return forwardTick(req, url, d, seq);

  let body: Uint8Array = new Uint8Array(0);
  if (req.method === "POST") {
    const read = await readBody(req, CLOUD_MAX_BODY_BYTES);
    if (!read.ok) return fail(read.reason);
    body = read.bytes;
  }

  if (id === "appSession") return appSession(req, url, body, d, seq);

  // The address count runs beside the caller's check; it never rejects. A request with no token and no
  // cookie is refused below with no database write, so it is not counted either.
  const signedIn = parseBearer(req.headers.get("authorization")) !== null || req.headers.get("cookie") !== null;
  const addressHit = signedIn ? d.shared("cloud.ip", ipSubject(addressOf(req.headers))) : null;
  const who = await callerOf(req, url, CLOUD_ROUTES[id], d);
  const address = addressHit ? await addressHit : null;
  if (address && !address.allowed) {
    d.note(`cloud:ip:${addressOf(req.headers) ?? "unknown"}`, "cloud_rate_limited", { headers: req.headers, reason: "Cloud request limit (address)" });
    return fail("rate_limited", rateRetryAfter(address.retryAfterSeconds));
  }
  if (!who.ok) return fail(who.code);
  const { caller } = who;
  if (caller.account.status === "suspended") return fail("suspended");

  const limited = await hitLimits(req, id, caller, body, d);
  if (limited) return fail("rate_limited", limited);

  if (caller.via === "device" && UPDATE_ROUTES.has(id) && rules) {
    const version = req.headers.get(EXTENSION_VERSION_HEADER);
    if (version !== null && belowMinVersion(version, rules.minVersion)) return fail("update_required");
  }
  const flags = rules?.flags ?? OPEN_FLAGS;
  if (CAPTURE_ROUTES.has(id) && !flags.capture) return fail("disabled");
  if (IMPORT_ROUTES.has(id)) {
    const platform = bodyPlatform(body);
    if (!flags.import || (platform !== null && !siteOn(flags, platform).import)) return fail("disabled");
  }

  if (id === "appTicket") return issueTicket(caller, d, seq);
  const marks = readsBody(id, body) ? countRead(req, caller, d) : null;
  const answer = await forward(req, url, caller, body, d, seq);
  await marks;
  return answer;
}

/** One chat body read in the day's marks; the read past a bound writes cloud_bulk_read. Never refuses, never throws. */
async function countRead(req: Request, c: Caller, d: DoorDeps): Promise<void> {
  const [account, fleet] = await Promise.all([d.shared(READ_MARKS.account, userSubject(c.userId)), d.shared(READ_MARKS.fleet, FLEET_SUBJECT)]);
  const ctx = { userId: c.userId, orgId: c.account.orgId, headers: req.headers };
  if (passedBound(READ_MARKS.account, account)) d.note(`cloud:reads:${c.userId}`, "cloud_bulk_read", { ...ctx, reason: "Chat body reads past the day's bound (account)" });
  if (passedBound(READ_MARKS.fleet, fleet)) d.note("cloud:reads:all", "cloud_bulk_read", { headers: req.headers, reason: "Chat body reads past the day's bound (every account)" });
}

/**
 * True for a request a page on this site made: its Origin is this origin,
 * or the https host the browser asked for, or the browser says so. On
 * Vercel the route's URL names www.coere.ai; behind any other proxy (next
 * start or next dev with one in front) it names the server's own address,
 * while the browser's Origin and Host still name the site. A page on
 * another site cannot send this site's Host, nor add a forwarded host to a
 * request that carries the cookie.
 */
export function fromThisSite(req: Request, url: URL): boolean {
  const origin = req.headers.get("origin");
  if (origin !== null) return origin === url.origin || origin === askedOrigin(req.headers);
  return req.headers.get("sec-fetch-site") === "same-origin";
}

function askedOrigin(headers: Headers): string | null {
  const host = headers.get("x-forwarded-host")?.split(",")[0]?.trim() || headers.get("host");
  return host ? `https://${host}` : null;
}

async function callerOf(req: Request, url: URL, route: CloudRoute, d: DoorDeps): Promise<Who> {
  const device = route.auth.includes("device");
  const page = route.auth.includes("page");
  if (device && (req.headers.get("authorization") !== null || !page)) {
    const auth = await d.device(req);
    if (!auth.ok) return { ok: false, code: auth.reason };
    return { ok: true, caller: { userId: auth.account.userId, deviceId: auth.account.deviceId, account: auth.account, via: "device" } };
  }
  if (!page) return { ok: false, code: "signed_out" };
  // A cookie sent with SameSite=None must come from this site's own pages, never from another site's form or script.
  if (!fromThisSite(req, url)) return { ok: false, code: "signed_out" };
  let userId: string | null = null;
  let deviceId: string | null = null;
  const cookie = readAppCookie(req.headers.get("cookie"));
  if (cookie) {
    const session = await d.appSession(secretSha(cookie));
    if (session === "unavailable") return { ok: false, code: "unavailable" };
    if (session) ({ userId, deviceId } = session);
  }
  userId ??= await d.sessionUser();
  if (!userId) return { ok: false, code: "signed_out" };
  const account = await d.account(userId);
  if (account === "unavailable") return { ok: false, code: "unavailable" };
  if (!account) return { ok: false, code: "signed_out" };
  return { ok: true, caller: { userId, deviceId, account: { ...account, deviceId }, via: "page" } };
}

/** The shared limits and the route's lane. The seconds to wait when one refused, else null. */
async function hitLimits(req: Request, id: CloudRouteId, c: Caller, body: Uint8Array, d: DoorDeps): Promise<number | null> {
  const subject = userSubject(c.userId);
  const uploads = CAPTURE_ROUTES.has(id) && body.byteLength > 0;
  const [minute, day, bytes] = await Promise.all([
    d.shared("cloud.user", subject),
    d.shared("cloud.user_day", subject),
    uploads ? d.shared("cloud.chats.user_day", subject, Math.ceil(body.byteLength / 1024)) : null,
  ]);
  const ctx = { userId: c.userId, orgId: c.account.orgId, headers: req.headers };
  for (const [answer, which] of [[minute, "account"], [day, "day"], [bytes, "uploads a day"]] as const) {
    if (answer && !answer.allowed) {
      d.note(`cloud:${which}:${c.userId}`, "cloud_rate_limited", { ...ctx, reason: `Cloud request limit (${which})` });
      // A day's limit waits for its window; the extension's queue backs off on its own.
      return which === "account" ? rateRetryAfter(answer.retryAfterSeconds) : answer.retryAfterSeconds;
    }
  }
  const lane = CLOUD_ROUTES[id].lane;
  if (!lane) return null;
  const bucket = cloudLaneBucket(lane, c.deviceId ?? `page:${c.userId}`);
  const hit = d.lane(bucket.key, bucket.limit);
  if (hit.ok) return null;
  d.note(`cloud:lane:${bucket.key}`, "cloud_rate_limited", { ...ctx, reason: `Cloud request limit (${lane})` });
  return rateRetryAfter(hit.retryAfterSeconds);
}

/** The signed document as published, cacheable for five minutes (6.1), or a 404 while there is none. */
function rulesAnswer(rules: RulesSnapshot | null): Response {
  if (!rules) return cloudProblem("not_found");
  return new Response(rules.text, {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=300",
      "x-robots-tag": "noindex",
      [RULES_SEQ_HEADER]: String(rules.seq),
    },
  });
}

async function issueTicket(c: Caller, d: DoorDeps, seq: number | null): Promise<Response> {
  if (c.deviceId === null) return cloudProblem("signed_out", { seq });
  const ticket = newTicket();
  const ends = await d.issueTicket(c.deviceId, secretSha(ticket));
  if (ends === "unavailable") return cloudProblem("unavailable", { seq });
  if (ends === null) return cloudProblem("signed_out", { seq });
  return json({ ticket, expiresAt: new Date(ends).toISOString() }, 200, seqHeader(seq));
}

async function appSession(req: Request, url: URL, body: Uint8Array, d: DoorDeps, seq: number | null): Promise<Response> {
  // The framed page posts its ticket itself; no other site may trade one.
  if (!fromThisSite(req, url)) return cloudProblem("signed_out", { seq });
  const address = addressOf(req.headers);
  const hit = await d.shared("cloud.session.ip", ipSubject(address));
  if (!hit.allowed) {
    d.note(`cloud:session:${address ?? "unknown"}`, "cloud_rate_limited", { headers: req.headers, reason: "Frame sign in limit (address)" });
    return cloudProblem("rate_limited", { seq, retryAfter: rateRetryAfter(hit.retryAfterSeconds) });
  }
  const ticket = readTicketBody(body);
  if (!ticket) return cloudProblem("bad_request", { seq });
  const token = newSessionToken();
  const session = await d.redeemTicket(secretSha(ticket), secretSha(token));
  if (session === "unavailable") return cloudProblem("unavailable", { seq });
  if (session === null) {
    d.note(`cloud:ticket:${address ?? "unknown"}`, "token_rejected", { headers: req.headers, reason: "Frame ticket refused" });
    return cloudProblem("signed_out", { seq });
  }
  d.frameSession(secretSha(token), session.userId, req.headers);
  const ends = Date.parse(session.expiresAt);
  const maxAge = Math.min(APP_SESSION_SECONDS, Math.floor((ends - d.now()) / 1000));
  return json({ expiresAt: new Date(ends).toISOString() }, 200, { ...seqHeader(seq), "set-cookie": appCookie(token, maxAge) });
}

const seqHeader = (seq: number | null): Record<string, string> => (seq === null ? {} : { [RULES_SEQ_HEADER]: String(seq) });

async function forward(req: Request, url: URL, c: Caller, body: Uint8Array, d: DoorDeps, seq: number | null): Promise<Response> {
  if (!d.cloudOrigin || !d.secret) {
    d.fault?.(d.cloudOrigin ? "no_secret" : "no_cloud");
    return cloudProblem("unavailable", { seq });
  }
  const path = url.pathname + url.search;
  const headers = new Headers(signService(d.secret, { method: req.method, path, userId: c.userId, body }, d.now()));
  for (const name of FORWARD_HEADERS) {
    const value = req.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  headers.set(HOP_HEADER, "1");
  return send(d, `${d.cloudOrigin}${path}`, { method: req.method, headers, body: req.method === "POST" ? (body as BodyInit) : undefined, signal: req.signal }, seq);
}

/** The tick, as sent: its own secret in `authorization`, no service credential. */
async function forwardTick(req: Request, url: URL, d: DoorDeps, seq: number | null): Promise<Response> {
  if (!d.cloudOrigin) {
    d.fault?.("no_cloud");
    return cloudProblem("unavailable", { seq });
  }
  const read = await readBody(req, TICK_MAX_BODY_BYTES);
  if (!read.ok) return cloudProblem(read.reason, { seq });
  const headers = new Headers({ [HOP_HEADER]: "1" });
  for (const name of ["authorization", "content-type"]) {
    const value = req.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  return send(d, `${d.cloudOrigin}${url.pathname}${url.search}`, { method: "POST", headers, body: read.bytes as BodyInit }, seq);
}

/** The call to apps/cloud and its answer passed back, with the site's API headers. */
async function send(d: DoorDeps, target: string, init: RequestInit, seq: number | null): Promise<Response> {
  let up: Response;
  try {
    up = await d.upstream(target, { ...init, cache: "no-store", redirect: "manual" });
  } catch (e) {
    // An abort is the caller leaving, not a fault.
    if (!init.signal?.aborted) d.fault?.("upstream_threw", e instanceof Error ? `${e.name}: ${e.message}` : String(e));
    return cloudProblem("unavailable", { seq });
  }
  const headers = new Headers(API_HEADERS);
  for (const name of RELAY_HEADERS) {
    const value = up.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  if (!headers.has(RULES_SEQ_HEADER) && seq !== null) headers.set(RULES_SEQ_HEADER, String(seq));
  // A redirect from apps/cloud is never followed or passed on: it would send the extension elsewhere.
  if (up.status >= 300 && up.status < 400) {
    d.fault?.("upstream_redirect", String(up.status));
    await up.body?.cancel().catch(() => {});
    return cloudProblem("unavailable", { seq });
  }
  const empty = up.status === 204 || up.status === 304;
  return new Response(empty ? null : up.body, { status: up.status, headers });
}
