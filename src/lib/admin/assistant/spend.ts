import "server-only";

import type Anthropic from "@anthropic-ai/sdk";

import { supabase } from "@/lib/supabase";

import { readCeilingInForce } from "../ceiling-read";
import { readAll } from "../read-all";

import { ASSISTANT_TAG } from "./model";

import { createSpendLedger, type UsageRow } from "./spend-ledger";

/**
 * The assistant's AI spend. Each call is one usage row through the same
 * record_usage the extension's calls use, with no account and no device and
 * a request id tagged admin_assistant, so it counts in the Spending page's
 * totals, by day and by model, without new SQL. Before each call the route
 * holds the assistant to the site's monthly ceiling, the one every account
 * has: when this UTC month's tagged rows reach it, the assistant stops
 * until the 1st. An aborted or failed round is a row too, from what its
 * stream reported, and a row that cannot be written stops the next call
 * until it is (spend-ledger.ts). The ledger lives per server instance.
 */

const monthStart = (now = new Date()): string => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

export async function assistantMonthMicros(): Promise<number> {
  const rows = await readAll<{ id: number; cost_micros: number }>(
    (a, b) =>
      supabase()
        .from("usage_events")
        .select("id, cost_micros")
        .like("request_id", `${ASSISTANT_TAG}:%`)
        .gte("created_at", monthStart())
        .order("id")
        .range(a, b),
    20_000,
  );
  return rows.reduce((s, r) => s + (Number(r.cost_micros) || 0), 0);
}

/** One usage row through record_usage. A failure is logged by its code; the ledger keeps the row and tries again. */
async function writeUsage(row: UsageRow): Promise<boolean> {
  try {
    const { error } = await supabase().rpc("record_usage", {
      p_user: null,
      p_device: null,
      p_kind: "message",
      p_model: row.model,
      p_input: row.input,
      p_output: row.output,
      p_cache_write: row.cacheWrite,
      p_cache_read: row.cacheRead,
      p_cost_micros: row.costMicros,
      p_status: row.status,
      p_duration_ms: row.durationMs,
      p_request_id: row.requestId,
    });
    if (error) console.error("[admin/assistant] usage row failed", error.code);
    return !error;
  } catch {
    console.error("[admin/assistant] usage row failed");
    return false;
  }
}

const ledger = createSpendLedger({ write: writeUsage, monthMicros: assistantMonthMicros, ceilingMicros: async () => (await readCeilingInForce()).micros });

/** Null when the assistant may call, else the sentence that says why not. */
export const assistantSpendRefusal = (): Promise<string | null> => ledger.refusal();

/** One call's usage row, whole or cut off. False when it could not be written yet. */
export const recordAssistantUsage = (msg: Anthropic.Beta.BetaMessage, durationMs: number, o?: { status?: number }): Promise<boolean> => ledger.record(msg, durationMs, o);
