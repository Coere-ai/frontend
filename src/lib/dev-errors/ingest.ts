import { createHash } from "node:crypto";

import { botFromUa } from "@/lib/analytics/bots";
import { browserFromUa, osFromUa } from "@/lib/analytics/client";
import { readJson } from "@/lib/v1/body";

import { ERROR_KINDS, groupKey, MAX_PAGE, scrubMessage, scrubPath, scrubStack, topFrame, type ErrorKind } from "./scrub";

/**
 * POST /api/dev-errors without the platform: the body read under its cap,
 * every field checked and scrubbed again, the fingerprint made, the bot
 * and origin checks and the limits, with the account lookup and the store
 * handed in so the tests drive it (docs/security.md 17).
 */

/** A batch is one page load's worth: twenty events at most, in 16 KB. */
export const MAX_BODY = 16 * 1024;
export const MAX_EVENTS = 20;

/** The extension's pages and workers a batch may name; any other name is refused. */
export const EXTENSION_PAGES = ["worker", "offscreen", "console", "onboarding", "popup"] as const;

/** Where a browser batch comes from. 'server' rows are written by the server alone (server.ts), never posted. */
export type Source = "site" | "extension";

/** One row as dev_error_record takes it. */
export interface StoredRow {
  fingerprint: string;
  kind: ErrorKind;
  message: string;
  top_frame: string;
  stack: string | null;
  source: Source | "server";
  page: string;
  browser: string | null;
  os: string | null;
  app_version: string | null;
  user_id: string | null;
  repeats: number;
}

export interface Batch {
  source: Source;
  app: string | null;
  events: Array<Omit<StoredRow, "browser" | "os" | "app_version" | "user_id" | "source">>;
}

/** The fingerprint: 16 hex characters of SHA-256 over the group key. */
export function fingerprintOf(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const VERSION = /^[0-9A-Za-z.+_-]{1,32}$/;

/** A page as a batch names it: a scrubbed site path, or one of the extension's page names. Null when it is neither. */
export function readPage(source: Source, raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  if (source === "extension") return (EXTENSION_PAGES as readonly string[]).includes(raw) ? raw : null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.length > 2048) return null;
  return scrubPath(raw).slice(0, MAX_PAGE);
}

/** The batch, checked and scrubbed, or null for anything else. An event that does not parse is dropped alone. */
export function parseBatch(body: unknown): Batch | null {
  if (!isRecord(body) || body.v !== 1) return null;
  const source = body.source === "site" || body.source === "extension" ? body.source : null;
  if (!source) return null;
  const page = readPage(source, body.page);
  if (!page || !Array.isArray(body.events) || body.events.length === 0 || body.events.length > MAX_EVENTS) return null;
  const app = typeof body.app === "string" && VERSION.test(body.app) ? body.app : null;
  const events: Batch["events"] = [];
  for (const e of body.events) {
    if (!isRecord(e) || !(ERROR_KINDS as readonly unknown[]).includes(e.kind) || typeof e.message !== "string" || !e.message.trim()) continue;
    const kind = e.kind as ErrorKind;
    const message = scrubMessage(e.message);
    const stack = scrubStack(e.stack);
    const repeats = Number.isInteger(e.repeats) ? Math.min(1000, Math.max(1, e.repeats as number)) : 1;
    const own = e.page === undefined ? page : readPage(source, e.page);
    if (!own) continue;
    events.push({ fingerprint: fingerprintOf(groupKey(kind, message, stack)), kind, message, top_frame: topFrame(stack), stack, page: own, repeats });
  }
  return events.length ? { source, app, events } : null;
}

/**
 * The line thin v4's background warns when it refuses a rules document
 * (coere-v2 apps/extension/src/thin/background/runtime.ts), which its
 * error report carries here. Each such report also writes a rules_refused
 * security event (coere-v2 docs/design/v4-thin.md 11), named by the
 * refusal: bad_sig, unknown_kid, rollback and the rest.
 */
export const RULES_REFUSED_LINE = /^Coere rules refused: ([a-z_]{1,20})$/;

/** The refusals an extension batch reports, each once. A site page never reports one. */
export function rulesRefusals(batch: Batch): string[] {
  if (batch.source !== "extension") return [];
  const out = new Set<string>();
  for (const e of batch.events) {
    const m = RULES_REFUSED_LINE.exec(e.message);
    if (m) out.add(m[1]!);
  }
  return [...out];
}

export interface IngestDeps {
  /** True when this address is over the limits. */
  limited(req: Request): Promise<boolean>;
  /** The signed in account for this batch, or null. */
  account(req: Request, source: Source): Promise<string | null>;
  /** Stores the rows; false when storage did not take them. */
  store(rows: StoredRow[]): Promise<boolean>;
  /** Writes rules_refused for each refusal a stored extension batch reported. Never waits. */
  rulesRefused?(reasons: string[], userId: string | null, req: Request): void;
}

const answer = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers: { "cache-control": "no-store", ...headers } });

/**
 * Whether the request may come from where it says: a site batch from this
 * site's own pages (an Origin, when sent, on this host), an extension batch
 * from an extension (an Origin of chrome-extension://, or none from its
 * worker). Anyone can forge either with a script; the limits bound that.
 */
export function originFits(req: Request, source: Source): boolean {
  const origin = req.headers.get("origin");
  if (source === "extension") return origin === null || /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

/** The whole route: 204 when stored, 400 for junk, 403 for a bot or a wrong origin, 413 too big, 429 over the limit, 503 when storage failed. */
export async function handleIngest(req: Request, deps: IngestDeps): Promise<Response> {
  const ua = req.headers.get("user-agent")?.slice(0, 512) ?? null;
  // A crawler that runs scripts reports the site's errors in its own browser; they say nothing about people's.
  if (!ua || botFromUa(ua)) return answer(403);
  if (await deps.limited(req)) return answer(429, { "retry-after": "60" });
  const read = await readJson(req, MAX_BODY);
  if (!read.ok) return answer(read.reason === "too_large" ? 413 : 400);
  const batch = parseBatch(read.value);
  if (!batch) return answer(400);
  if (!originFits(req, batch.source)) return answer(403);
  const userId = await deps.account(req, batch.source).catch(() => null);
  const browser = browserFromUa(ua);
  const os = osFromUa(ua);
  const rows: StoredRow[] = batch.events.map((e) => ({ ...e, source: batch.source, browser, os, app_version: batch.app, user_id: userId }));
  if (!(await deps.store(rows))) return answer(503);
  const refusals = rulesRefusals(batch);
  if (refusals.length) deps.rulesRefused?.(refusals, userId, req);
  return answer(204);
}
