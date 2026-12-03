import { isRecord } from "../v1/body";
import { CLOCK_AHEAD_MS, parseInstallId } from "./install-id";

/**
 * The body of POST /api/v1/install (docs/accounts.md 8.13): the
 * extension's one anonymous message on install, with its random install id,
 * its version and the browser's language, and nothing else. A new install's
 * id must have been made in the last 30 days (a retried ping can be days
 * late); an install from before this version pings with reason "update"
 * and any id made since 2026. Either may be up to a day ahead of the
 * server's clock (CLOCK_AHEAD_MS), since a computer's clock can run fast.
 */

export interface InstallPing {
  installId: string;
  version: string;
  /** Lowercase, as stored. */
  lang: string;
  reason: "install" | "update";
}

const VERSION = /^[0-9]{1,5}(\.[0-9]{1,5}){0,3}$/;
const LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,2}$/;
const FIELDS = new Set(["installId", "version", "lang", "reason"]);
const DAY = 86_400_000;
export const UPDATE_SINCE = Date.UTC(2026, 0, 1);

export function parseInstallPing(body: unknown, now: number): InstallPing | null {
  if (!isRecord(body)) return null;
  if (Object.keys(body).some((k) => !FIELDS.has(k))) return null;
  const { installId, version, lang, reason } = body;
  if (reason !== "install" && reason !== "update") return null;
  const id = parseInstallId(installId);
  if (!id) return null;
  if (id.at > now + CLOCK_AHEAD_MS) return null;
  if (reason === "install" && id.at < now - 30 * DAY) return null;
  if (reason === "update" && id.at < UPDATE_SINCE) return null;
  if (typeof version !== "string" || !VERSION.test(version)) return null;
  if (typeof lang !== "string" || lang.length > 16 || !LANG.test(lang)) return null;
  return { installId: id.id, version, lang: lang.toLowerCase(), reason };
}

/**
 * The install id the extension named in its `coere.hello` answer, which the
 * sign up page passes on (docs/accounts.md 3.1.4). The same window as an
 * update's ping: made since 2026 and at most a day ahead. Anyone could post
 * such an id with an update ping already, so taking it from the page lets
 * nothing through that the gate did not allow before. The version is kept
 * only when well formed.
 */
export function parseVouch(installId: unknown, version: unknown, now: number): { installId: string; version: string | null } | null {
  const id = parseInstallId(installId);
  if (!id || id.at < UPDATE_SINCE || id.at > now + CLOCK_AHEAD_MS) return null;
  return { installId: id.id, version: typeof version === "string" && VERSION.test(version) ? version : null };
}
