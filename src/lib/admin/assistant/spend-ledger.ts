/**
 * The assistant's spend rules, apart from the database (spend.ts wires
 * them to record_usage and usage_events). Pure, so the tests pin them.
 *
 * - Each call is one usage row. A round that is aborted or fails after the
 *   stream began is still a row: the loop hands over what the stream
 *   reported (message_start's input and cache counts, message_delta's
 *   output count when it came), and the output counts at least the text,
 *   thinking and tool input that streamed, about 4 characters a token, since
 *   a cut off stream never sends its final output count.
 * - When a row cannot be written, it is kept in memory and counted against
 *   the ceiling, and the gate fails closed: no new call starts until the row
 *   is written. Each check tries to write it again first. A write that
 *   failed but in fact went through counts twice, which errs toward the
 *   ceiling.
 */

import type Anthropic from "@anthropic-ai/sdk";

import { costMicros } from "@/lib/v1/prices";

import { ASSISTANT_TAG } from "./model";

export interface UsageRow {
  model: string;
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
  costMicros: number;
  status: number;
  durationMs: number;
  requestId: string;
}

export const RECORD_FAILED = "The assistant could not record what its last answer cost, so it waits until it can. Try again in a minute.";

const CHARS_PER_TOKEN = 4;

/** The output a message shows it streamed, in tokens, from its blocks. */
function streamedOutput(msg: Anthropic.Beta.BetaMessage): number {
  let chars = 0;
  for (const b of (msg.content ?? []) as unknown as Record<string, unknown>[]) {
    if (typeof b.text === "string") chars += b.text.length;
    if (typeof b.thinking === "string") chars += b.thinking.length;
    if (b.type === "tool_use" || b.type === "server_tool_use") chars += JSON.stringify(b.input ?? {}).length;
  }
  return Math.ceil(chars / CHARS_PER_TOKEN);
}

/** One call's row. `status` is 200 for a whole answer, 499 for one the admin aborted, the API's status for an error. */
export function usageRow(msg: Anthropic.Beta.BetaMessage, durationMs: number, o: { status?: number } = {}): UsageRow {
  const u = msg.usage ?? ({} as Anthropic.Beta.BetaUsage);
  const status = o.status ?? 200;
  const reported = Math.max(0, u.output_tokens ?? 0);
  const tokens = {
    input: Math.max(0, u.input_tokens ?? 0),
    output: status === 200 ? reported : Math.max(reported, streamedOutput(msg)),
    cacheRead: Math.max(0, u.cache_read_input_tokens ?? 0),
    cacheWrite: Math.max(0, u.cache_creation_input_tokens ?? 0),
  };
  return {
    model: msg.model,
    ...tokens,
    costMicros: costMicros(msg.model, tokens, "direct"),
    status,
    durationMs: Math.max(0, Math.round(durationMs)),
    requestId: `${ASSISTANT_TAG}:${msg.id}`.slice(0, 120),
  };
}

export interface LedgerStore {
  /** Writes one row; true when it was stored. */
  write(row: UsageRow): Promise<boolean>;
  /** This UTC month's assistant spend, as stored. */
  monthMicros(): Promise<number>;
  /** The site's monthly ceiling in force. */
  ceilingMicros(): Promise<number>;
}

export interface SpendLedger {
  refusal(): Promise<string | null>;
  record(msg: Anthropic.Beta.BetaMessage, durationMs: number, o?: { status?: number }): Promise<boolean>;
  unrecordedMicros(): number;
}

export function createSpendLedger(store: LedgerStore): SpendLedger {
  const unwritten: UsageRow[] = [];
  const unrecordedMicros = () => unwritten.reduce((sum, r) => sum + r.costMicros, 0);
  return {
    unrecordedMicros,
    async refusal() {
      // A row that could not be written goes first; until it is stored, nothing new starts.
      while (unwritten.length) {
        if (!(await store.write(unwritten[0]!).catch(() => false))) return RECORD_FAILED;
        unwritten.shift();
      }
      const [spent, ceiling] = await Promise.all([store.monthMicros(), store.ceilingMicros()]);
      if (spent + unrecordedMicros() < ceiling) return null;
      return `The assistant has used this month's AI ceiling of $${(ceiling / 1e6).toFixed(2)}. It works again on the 1st, or raise the ceiling on Limits.`;
    },
    async record(msg, durationMs, o = {}) {
      const row = usageRow(msg, durationMs, o);
      if (await store.write(row).catch(() => false)) return true;
      unwritten.push(row);
      return false;
    },
  };
}
