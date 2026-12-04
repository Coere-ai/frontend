import "server-only";

import type Anthropic from "@anthropic-ai/sdk";

import { costMicros } from "@/lib/v1/prices";
import { supabase } from "@/lib/supabase";

import { readCeilingInForce } from "../ceiling-read";
import { readAll } from "../read-all";

import { ASSISTANT_TAG } from "./model";

/**
 * The assistant's AI spend. Each call is one usage row through the same
 * record_usage the extension's calls use, with no account and no device and
 * a request id tagged admin_assistant, so it counts in the Spending page's
 * totals, by day and by model, without new SQL. Before each call the route
 * holds the assistant to the site's monthly ceiling, the one every account
 * has: when this UTC month's tagged rows reach it, the assistant stops
 * until the 1st.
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

/** Null when the assistant may call, else the sentence that says why not. */
export async function assistantSpendRefusal(): Promise<string | null> {
  const [spent, ceiling] = await Promise.all([assistantMonthMicros(), readCeilingInForce()]);
  if (spent < ceiling.micros) return null;
  const dollars = (ceiling.micros / 1e6).toFixed(2);
  return `The assistant has used this month's AI ceiling of $${dollars}. It works again on the 1st, or raise the ceiling on Limits.`;
}

/** One call's usage row. A failure is logged by its code and never fails the answer. */
export async function recordAssistantUsage(msg: Anthropic.Beta.BetaMessage, durationMs: number): Promise<void> {
  const u = msg.usage;
  const tokens = { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 };
  try {
    const { error } = await supabase().rpc("record_usage", {
      p_user: null,
      p_device: null,
      p_kind: "message",
      p_model: msg.model,
      p_input: tokens.input,
      p_output: tokens.output,
      p_cache_write: tokens.cacheWrite,
      p_cache_read: tokens.cacheRead,
      p_cost_micros: costMicros(msg.model, tokens, "direct"),
      p_status: 200,
      p_duration_ms: Math.max(0, Math.round(durationMs)),
      p_request_id: `${ASSISTANT_TAG}:${msg.id}`.slice(0, 120),
    });
    if (error) console.error("[admin/assistant] usage row failed", error.code);
  } catch {
    console.error("[admin/assistant] usage row failed");
  }
}
