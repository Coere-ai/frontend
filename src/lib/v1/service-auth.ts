import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * The service credential (coere-v2 docs/design/v4-thin.md 7.2). Thin v4's
 * memory builds run on a second Vercel project, coere-v2's `apps/cloud`,
 * which has no device token. It makes each AI call through this site's
 * proxy as the account it builds for, with two headers:
 *
 *   x-coere-user: <the account's uuid>
 *   x-coere-service: v1.<unix seconds>.<base64url HMAC-SHA256>
 *
 * The MAC covers the method, the path with its query, the user id, the time
 * and the SHA-256 of the body, under COERE_SERVICE_SECRET, which both
 * projects hold and nothing else does. COERE_SERVICE_SECRET_NEXT, when set,
 * is accepted too, so the secret can rotate with no failed call. The header
 * is good for 60 seconds either side of this server's clock.
 *
 * This is the check alone; the gate's service path (lane A) asks
 * `cloud_service_account()` for the account once this passes, and then
 * applies every limit as it does for a browser. coere-v2's
 * `packages/api/src/cloud/service-auth.ts` signs; both files prove
 * themselves against the same test vector. Pure: no secret is read here
 * except from the env object handed in.
 */

export const SERVICE_HEADER = "x-coere-service";
export const SERVICE_USER_HEADER = "x-coere-user";
export const SERVICE_WINDOW_SECONDS = 60;
export const SERVICE_SECRET_MIN_BYTES = 32;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEADER = /^v1\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** A secret's bytes from its env value (unpadded base64url), or null when missing or under 32 bytes. */
export function parseServiceSecret(text: string | undefined): Buffer | null {
  const t = text?.trim();
  if (!t || !BASE64URL.test(t)) return null;
  const bytes = Buffer.from(t, "base64url");
  return bytes.length >= SERVICE_SECRET_MIN_BYTES ? bytes : null;
}

/**
 * Why parseServiceSecret refuses a value, in words safe for a log: never
 * the value, its length or any part of it. Null when the value is good.
 */
export function serviceSecretProblem(text: string | undefined): string | null {
  const t = text?.trim();
  if (!t) return "is not set for this deployment (set it for Production, then redeploy)";
  if (!BASE64URL.test(t)) return "is not unpadded base64url (only A-Z a-z 0-9 - _, no = + / or quotes)";
  if (Buffer.from(t, "base64url").length < SERVICE_SECRET_MIN_BYTES) return "is shorter than 32 bytes";
  return null;
}

/** The current secret and the next one, from the environment. Either may be null. */
export function serviceSecrets(env: Readonly<Record<string, string | undefined>>): Array<Buffer | null> {
  return [parseServiceSecret(env.COERE_SERVICE_SECRET), parseServiceSecret(env.COERE_SERVICE_SECRET_NEXT)];
}

/** The exact text the MAC covers, one part a line. The same as coere-v2's serviceMessage. */
export function serviceMessage(r: { method: string; path: string; userId: string; body: Uint8Array }, time: number): string {
  const bodyHash = createHash("sha256").update(r.body).digest("hex");
  return ["coere-service-v1", r.method.toUpperCase(), r.path, r.userId, String(time), bodyHash].join("\n");
}

export type ServiceCheck = { ok: true; userId: string } | { ok: false; reason: "absent" | "malformed" | "stale" | "bad_mac" | "no_secret" };

/**
 * Checks a request's service headers. `path` is the URL's path and query as
 * received; `body` the exact bytes read. `absent` means neither header is
 * there, so the gate goes on to the device token; any other refusal is a
 * 401 and worth a security note, since only apps/cloud sends these headers.
 */
export function checkService(
  secrets: ReadonlyArray<Buffer | null>,
  r: { method: string; path: string; body: Uint8Array; header: string | null; user: string | null },
  now: number,
): ServiceCheck {
  if (r.header === null && r.user === null) return { ok: false, reason: "absent" };
  const keys = secrets.filter((s): s is Buffer => s !== null);
  if (keys.length === 0) return { ok: false, reason: "no_secret" };
  const m = r.header === null ? null : HEADER.exec(r.header);
  if (!m || r.user === null || !UUID.test(r.user)) return { ok: false, reason: "malformed" };
  const time = Number(m[1]);
  if (Math.abs(Math.floor(now / 1000) - time) > SERVICE_WINDOW_SECONDS) return { ok: false, reason: "stale" };
  const mac = Buffer.from(m[2]!, "base64url");
  if (mac.length !== 32) return { ok: false, reason: "malformed" };
  const message = serviceMessage({ method: r.method, path: r.path, userId: r.user, body: r.body }, time);
  for (const key of keys) {
    if (timingSafeEqual(createHmac("sha256", key).update(message).digest(), mac)) return { ok: true, userId: r.user };
  }
  return { ok: false, reason: "bad_mac" };
}

/** Makes the two headers, for tests and for a stub of apps/cloud. */
export function signService(secret: Buffer, r: { method: string; path: string; userId: string; body: Uint8Array }, now: number): Record<string, string> {
  const time = Math.floor(now / 1000);
  const mac = createHmac("sha256", secret).update(serviceMessage(r, time)).digest("base64url");
  return { [SERVICE_HEADER]: `v1.${time}.${mac}`, [SERVICE_USER_HEADER]: r.userId };
}
