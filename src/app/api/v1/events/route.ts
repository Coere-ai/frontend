import { after } from "next/server";

import { DAY_RUNS, parseMeasures } from "@/lib/growth/measures";
import { retention, type PurgeDb } from "@/lib/retention/purge";
import { supabase } from "@/lib/supabase";
import { readJson } from "@/lib/v1/body";
import { isMissingFunction, parseEvents, storeEvents } from "@/lib/v1/events";
import { gate } from "@/lib/v1/gate";
import { noContent, problem } from "@/lib/v1/http";
import { problemFor } from "@/lib/v1/refusals";

// POST /api/v1/events (docs/accounts.md 6.7, 8.9)
//
// A batch of feature counts. One record_app_events_capped call holds it to
// the account's daily bounds, across all its devices, stores it and adds it
// to the person's, their organization's and today's totals and to the
// activity rollups, with each entry's AI, hour and tokens sent. While the
// person has usage statistics off, the database stores and adds nothing, and
// this still answers 204, so the extension drops the batch. Before migration
// 20261126100000_activity it goes merged by kind, as before (events.ts).
//
// The optional `measures` array (timings and sizes, src/lib/growth/measures.ts)
// goes to record_app_measures after the counts; a bad measure is dropped
// alone, and an empty `events` is allowed beside measures.
//
// After the answer, at most once a day, the retention purge runs one
// bounded batch (src/lib/retention/purge.ts).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const g = await gate(req, { metered: false });
  if (!g.ok) return problemFor(g.refusal, g.retryAfter);
  const body = await readJson(req, 32 * 1024);
  if (!body.ok) return problem(body.reason);
  const events = parseEvents(body.value);
  if (!events) return problem("bad_request");
  const error = events.length > 0 ? await storeEvents(supabase(), g.account.userId, g.account.deviceId, events) : null;
  if (retention.due()) purgeAfter();
  if (error) {
    console.error("record_app_events failed", error.code);
    return problem("unavailable");
  }
  await storeMeasures(g.account.userId, body.value);
  return noContent();
}

/**
 * The batch's timings and sizes, after its counts are stored. A failure is
 * logged with its code and the answer stays 204, so the extension never
 * sends the counts twice. Before migration 20261210000000_growth there is
 * no function, and the measures are dropped.
 */
async function storeMeasures(userId: string, body: unknown): Promise<void> {
  const { measures } = parseMeasures(body);
  if (measures.length === 0) return;
  try {
    const { error } = await supabase().rpc("record_app_measures", { p_user: userId, p_measures: measures, p_day_runs: DAY_RUNS });
    if (error && !isMissingFunction(error)) console.error("record_app_measures failed", error.code);
  } catch {
    console.error("record_app_measures failed");
  }
}

/** The purge, once the answer is out. Outside a request (a script, a test) it simply runs. */
function purgeAfter(): void {
  const run = () => retention.run(supabase() as unknown as PurgeDb);
  try {
    after(run);
  } catch {
    void run();
  }
}
