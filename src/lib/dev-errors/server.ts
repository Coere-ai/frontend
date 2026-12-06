import { fingerprintOf, type StoredRow } from "./ingest";
import { groupKey, scrubMessage, scrubPath, scrubStack } from "./scrub";

export { httpLine } from "./scrub";

/**
 * Server errors for the admin Dev page (docs/admin.md, Dev): a route that
 * threw (instrumentation.ts), the cloud front door answering 5xx with its
 * reason, and a failed build step. Each is scrubbed as a browser's error
 * is (no query, email, id, key or token), grouped the same way, and
 * written with source 'server' and the route as its page.
 *
 * Repeats fold in this instance's memory: one fault writes at most once a
 * minute, the repeats since riding on the next write, and the instance
 * writes at most 30 rows a minute in all. dev_error_record's flood guard
 * then caps a group at 200 events an hour, as for browsers.
 */

export interface ServerError {
  /** The route, such as `/api/v1/cloud/app/call`. Its query goes, ids become `:id`. */
  route: string;
  message: string;
  stack?: string | null;
}

/** dev_error_record over the service role, or false. Handed in so the tests drive it. */
export type ServerStore = (rows: StoredRow[]) => Promise<boolean>;

export const KEY_WINDOW_MS = 60_000;
export const MINUTE_MAX = 30;

export interface ServerRecorder {
  /** The row to write now, or null when it folds into a later one. */
  take(e: ServerError): StoredRow | null;
  /** Records one error; never throws, and resolves once the write ends. */
  record(e: ServerError): Promise<void>;
}

export function createServerRecorder(store: () => ServerStore | null, now: () => number = Date.now): ServerRecorder {
  const keys = new Map<string, { at: number; folded: number }>();
  const minute: number[] = [];

  function take(e: ServerError): StoredRow | null {
    const message = scrubMessage(e.message);
    const stack = scrubStack(e.stack ?? null);
    const page = scrubPath(e.route || "/");
    const key = groupKey("error", message, stack);
    const t = now();
    const had = keys.get(key);
    if (had && t - had.at < KEY_WINDOW_MS) {
      had.folded = Math.min(999_999, had.folded + 1);
      return null;
    }
    while (minute.length && t - minute[0]! >= 60_000) minute.shift();
    if (minute.length >= MINUTE_MAX) {
      if (had) had.folded = Math.min(999_999, had.folded + 1);
      return null;
    }
    const repeats = 1 + (had?.folded ?? 0);
    keys.set(key, { at: t, folded: 0 });
    if (keys.size > 5_000) for (const [k, v] of keys) if (t - v.at >= KEY_WINDOW_MS) keys.delete(k);
    minute.push(t);
    return { fingerprint: fingerprintOf(key), kind: "error", message, top_frame: "", stack, source: "server", page, browser: null, os: null, app_version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || null, user_id: null, repeats };
  }

  async function record(e: ServerError): Promise<void> {
    try {
      const write = store();
      if (!write) return;
      const row = take(e);
      if (row) await write([row]);
    } catch {
      // Recording an error never adds one.
    }
  }

  return { take, record };
}

async function liveStore(rows: StoredRow[]): Promise<boolean> {
  const { supabase, supabaseConfigured } = await import("@/lib/supabase");
  if (!supabaseConfigured()) return false;
  const { error } = await supabase().rpc("dev_error_record", { p_rows: rows });
  return !error;
}

/** The one the site's server shares. */
export const serverErrors = createServerRecorder(() => liveStore);
