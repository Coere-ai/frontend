import type { CloudLane } from "../lanes";

/**
 * Thin v4's cloud routes (coere-v2 docs/design/v4-thin.md 13.1), as the
 * front door needs them: the method, the path, who may call it and its
 * limiter lane. coere-v2's `@coere/api/cloud` routes.ts is the source; this
 * site cannot import it, so this is a copy, and both repos' tests hold the
 * same lines (cloudRouteLines), so the two cannot drift apart.
 *
 * Pure: the tests and the route share it.
 */

export const CLOUD_PREFIX = "/api/v1/cloud";

/** Every cloud answer names the newest rules seq here (6.3), so a kill switch lands within one call. */
export const RULES_SEQ_HEADER = "x-coere-rules-seq";

/** The extension's own version, sent on every device call, for `update_required` (6.6). */
export const EXTENSION_VERSION_HEADER = "x-coere-version";

/** The most a request body may be on the wire (4.2): 4 MiB, under Vercel's 4.5 MB cap. */
export const CLOUD_MAX_BODY_BYTES = 4 * 1024 * 1024;

/**
 * `device` is the extension's bearer token, `page` a signed in page (the
 * `coere_app` frame cookie or the site's own session), `ticket` the one time
 * ticket a frame trades for that cookie, `tick` the build tick's secret,
 * `none` anyone.
 */
export type CloudAuth = "none" | "device" | "page" | "ticket" | "tick";

export interface CloudRoute {
  method: "GET" | "POST";
  path: string;
  auth: readonly CloudAuth[];
  lane: CloudLane | null;
}

const route = (method: CloudRoute["method"], tail: string, auth: readonly CloudAuth[], lane: CloudLane | null): CloudRoute => ({
  method,
  path: `${CLOUD_PREFIX}${tail}`,
  auth,
  lane,
});

const DEVICE = ["device"] as const;
const SIGNED_IN = ["page", "device"] as const;

export const CLOUD_ROUTES = {
  rules: route("GET", "/rules", ["none"], null),
  state: route("GET", "/state", DEVICE, "cloud.app"),
  chatsUpload: route("POST", "/chats", DEVICE, "cloud.chats"),
  chatsLarge: route("POST", "/chats/large", DEVICE, "cloud.chats"),
  chatsLargeCommit: route("POST", "/chats/large/commit", DEVICE, "cloud.chats"),
  tombstones: route("GET", "/chats/tombstones", DEVICE, "cloud.chats"),
  context: route("POST", "/context", DEVICE, "cloud.context"),
  contextBlock: route("POST", "/context/block", DEVICE, "cloud.context"),
  contextSent: route("POST", "/context/sent", DEVICE, "cloud.context"),
  contextWarm: route("POST", "/context/warm", DEVICE, "cloud.context"),
  contextPage: route("POST", "/context/page", DEVICE, "cloud.context"),
  recall: route("POST", "/recall", DEVICE, "cloud.recall"),
  transfer: route("POST", "/transfer", DEVICE, "cloud.app"),
  appTicket: route("POST", "/app/ticket", DEVICE, "cloud.app"),
  appSession: route("POST", "/app/session", ["ticket"], "cloud.app"),
  appCall: route("POST", "/app/call", SIGNED_IN, "cloud.app"),
  buildRead: route("GET", "/build", SIGNED_IN, "cloud.app"),
  buildStart: route("POST", "/build", SIGNED_IN, "cloud.app"),
  buildNudge: route("POST", "/build/nudge", SIGNED_IN, "cloud.app"),
  buildTick: route("POST", "/build/tick", ["tick"], null),
} as const satisfies Record<string, CloudRoute>;

export type CloudRouteId = keyof typeof CLOUD_ROUTES;

/** The route a method and path name, or null. */
export function cloudRouteOf(method: string, path: string): CloudRouteId | null {
  for (const [id, r] of Object.entries(CLOUD_ROUTES)) {
    if (r.method === method && r.path === path) return id as CloudRouteId;
  }
  return null;
}

/** The table as plain lines, `METHOD path auth+auth lane`, word for word as coere-v2's cloudRouteLines. */
export function cloudRouteLines(): string[] {
  return Object.values(CLOUD_ROUTES).map((r) => `${r.method} ${r.path} ${r.auth.join("+")} ${r.lane ?? "-"}`);
}

/**
 * What the rules' switches and the minimum version stop (6.1, 6.6):
 * `capture` is the upload, `import` is picking memory for a send, and
 * `update` is every in page feature an old extension must not run.
 * Recording a send that already happened (`/context/sent`) is never
 * stopped, so the ledger stays true.
 */
export const CAPTURE_ROUTES: ReadonlySet<CloudRouteId> = new Set(["chatsUpload", "chatsLarge", "chatsLargeCommit"]);
export const IMPORT_ROUTES: ReadonlySet<CloudRouteId> = new Set(["context", "contextBlock", "contextWarm", "contextPage"]);
export const UPDATE_ROUTES: ReadonlySet<CloudRouteId> = new Set([...CAPTURE_ROUTES, ...IMPORT_ROUTES, "tombstones", "contextSent", "recall", "transfer"]);
