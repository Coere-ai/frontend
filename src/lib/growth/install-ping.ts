import { isRecord } from "../v1/body";
import { parseInstallId } from "./install-id";

/**
 * The body of POST /api/v1/install (docs/accounts.md 8.13): the
 * extension's one anonymous message on install, with its random install id,
 * its version and the browser's language, and nothing else. A new install's
 * id must have been made in the last 30 days (a retried ping can be days
 * late) and at most 10 minutes ahead; an install from before this version
 * pings with reason "update" and any id made since 2026.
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
  if (reason === "install" && (id.at < now - 30 * DAY || id.at > now + 10 * 60_000)) return null;
  if (reason === "update" && (id.at < UPDATE_SINCE || id.at > now + 10 * 60_000)) return null;
  if (typeof version !== "string" || !VERSION.test(version)) return null;
  if (typeof lang !== "string" || lang.length > 16 || !LANG.test(lang)) return null;
  return { installId: id.id, version, lang: lang.toLowerCase(), reason };
}
