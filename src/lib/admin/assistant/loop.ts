/**
 * One turn of the admin assistant: a manual tool loop over streamed calls.
 * Each round streams the answer's text to the sidebar as it comes, then
 * runs the read tools and `open` on the server and goes again. When the
 * model calls an act tool the turn stops and hands the sidebar a proposal
 * per call, with the read results of the same round, so the sidebar can
 * send every result of that round together once the admin has chosen. The
 * client, the readers and the spend checks are handed in, so the tests run
 * it with stand ins and never reach the API.
 */

import Anthropic from "@anthropic-ai/sdk";
import type { BetaMessageStreamParams } from "@anthropic-ai/sdk/resources/beta/messages/messages";

import { ASSISTANT_EFFORT, ASSISTANT_MAX_ROUNDS, ASSISTANT_MAX_TOKENS, ASSISTANT_MODEL } from "./model";
import { SYSTEM_PROMPT } from "./prompt";
import type { AssistantMessage, Proposal, StreamEvent, ToolResult } from "./protocol";
import { runTool, TOOLS, type AssistantDeps } from "./tools";

export type StreamParams = BetaMessageStreamParams;

/** The part of a message stream the loop uses. */
export interface TurnStream {
  on(event: "text", listener: (delta: string) => void): unknown;
  /** Each raw event with the message so far: its usage is what message_start and message_delta reported. */
  on(event: "streamEvent", listener: (event: unknown, snapshot: Anthropic.Beta.BetaMessage) => void): unknown;
  finalMessage(): Promise<Anthropic.Beta.BetaMessage>;
}

export interface TurnClient {
  stream(params: StreamParams, options?: { signal?: AbortSignal }): TurnStream;
}

export interface SpendGate {
  /** Null when a call may go out, else why not. */
  refusal(): Promise<string | null>;
  /**
   * One call's usage. A round cut off by an abort (status 499) or an error
   * (the API's status) is recorded too, from the message as streamed so far.
   */
  record(msg: Anthropic.Beta.BetaMessage, durationMs: number, o?: { status?: number }): Promise<unknown>;
}

/** The status a cut off round is recorded with. */
function cutStatus(err: unknown, aborted: boolean): number {
  if (aborted) return 499;
  if (err instanceof Anthropic.APIError && typeof err.status === "number") return err.status;
  return 502;
}

const STEP: Record<string, string> = {
  search_admin: "Searching the panel",
  read_figures: "Reading figures",
  lookup_accounts: "Looking up accounts",
  list_invites: "Reading invites",
  list_referrals: "Reading referrals",
  list_blocks: "Reading blocks",
  security_events: "Reading security events",
  open: "Finding the place",
};

const SOURCE_WORD: Record<string, string> = {
  statistics: "Statistics",
  activity: "Statistics",
  growth: "Growth",
  retention: "Retention",
  spending: "Spending",
  limits: "Limits",
  security_summary: "Security",
  email: "Email",
  users: "Users",
  organizations: "Organizations",
  interested: "Interested",
};

export function stepText(name: string, input: unknown): string {
  if (name === "read_figures") {
    const source = (input as { source?: unknown } | null)?.source;
    const word = typeof source === "string" ? SOURCE_WORD[source] : undefined;
    return word ? `Reading ${word} figures` : STEP.read_figures!;
  }
  return STEP[name] ?? "Preparing an approval card";
}

/** The request for one round. The system prompt and the tools are the same bytes every time, so both cache. */
export function roundParams(messages: AssistantMessage[]): StreamParams {
  return {
    model: ASSISTANT_MODEL,
    max_tokens: ASSISTANT_MAX_TOKENS,
    betas: ["server-side-fallback-2026-07-01"],
    // On a refusal the API retries on its default fallback model inside the same call.
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort: ASSISTANT_EFFORT },
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    tools: TOOLS,
    // Also caches the conversation so far, up to its newest block.
    cache_control: { type: "ephemeral" },
    messages,
  };
}

/** A failed call in words the admin can act on. */
export function apiErrorText(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return "The Claude API key on the server was refused. Check the key in the site settings.";
  if (err instanceof Anthropic.RateLimitError) return "Claude is busy right now. Try again in a minute.";
  if (err instanceof Anthropic.BadRequestError) return "Claude could not read this conversation. Clear the chat and ask again.";
  if (err instanceof Anthropic.APIConnectionError) return "Could not reach Claude. Try again in a minute.";
  if (err instanceof Anthropic.APIError) return "Claude did not answer. Try again in a minute.";
  return "The assistant stopped. Try again in a minute.";
}

export async function runTurn(o: { client: TurnClient; deps: AssistantDeps; spend: SpendGate; messages: AssistantMessage[]; emit: (e: StreamEvent) => void; signal?: AbortSignal; now?: () => number }): Promise<void> {
  const now = o.now ?? (() => Date.now());
  const added: AssistantMessage[] = [];
  let retries = 0;
  for (let round = 0; round < ASSISTANT_MAX_ROUNDS; round++) {
    const refusal = await o.spend.refusal();
    if (refusal) {
      o.emit({ type: "error", error: refusal });
      o.emit({ type: "done", messages: added });
      return;
    }
    if (round > 0) o.emit({ type: "text", text: "\n\n" });
    const started = now();
    let msg: Anthropic.Beta.BetaMessage;
    // The message as the stream reported it so far, so a round cut off by an
    // abort or an error is still counted against the ceiling.
    let sofar: Anthropic.Beta.BetaMessage | null = null;
    try {
      const stream = o.client.stream(roundParams([...o.messages, ...added]), { signal: o.signal });
      stream.on("text", (delta) => o.emit({ type: "text", text: delta }));
      stream.on("streamEvent", (_event, snapshot) => {
        sofar = snapshot;
      });
      msg = await stream.finalMessage();
      retries = 0;
    } catch (err) {
      const cut = sofar as Anthropic.Beta.BetaMessage | null;
      if (cut) await o.spend.record(cut, now() - started, { status: cutStatus(err, Boolean(o.signal?.aborted)) }).catch(() => undefined);
      // A tool input that could not be parsed at all, or a dropped connection, is tried again once; API errors are not.
      if (!(err instanceof Anthropic.APIError) && !o.signal?.aborted && retries++ < 1) {
        round--;
        continue;
      }
      o.emit({ type: "error", error: apiErrorText(err) });
      o.emit({ type: "done", messages: added });
      return;
    }
    await o.spend.record(msg, now() - started);
    added.push({ role: "assistant", content: msg.content as Anthropic.Beta.BetaContentBlockParam[] });

    if (msg.stop_reason === "refusal") {
      o.emit({ type: "error", error: "The assistant would not answer that. Ask another way, or look on the page." });
      o.emit({ type: "done", messages: added });
      return;
    }
    const uses = msg.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (!uses.length || msg.stop_reason !== "tool_use") {
      if (msg.stop_reason === "max_tokens") o.emit({ type: "error", error: "The answer was cut off. Ask for less at once." });
      o.emit({ type: "done", messages: added });
      return;
    }

    const results: ToolResult[] = [];
    const proposals: Proposal[] = [];
    for (const use of uses) {
      o.emit({ type: "step", text: stepText(use.name, use.input) });
      const out = await runTool(use.name, use.input, o.deps);
      if (out.kind === "proposal") {
        proposals.push({ ...out.proposal, toolUseId: use.id });
        continue;
      }
      results.push({ type: "tool_result", tool_use_id: use.id, content: out.content, ...(out.isError ? { is_error: true } : {}) });
      if (out.link) o.emit({ type: "link", ...out.link });
    }
    if (proposals.length) {
      o.emit({ type: "proposal", proposals, results, messages: added });
      return;
    }
    added.push({ role: "user", content: results });
  }
  o.emit({ type: "error", error: "That took more steps than one answer may. Ask a narrower question." });
  o.emit({ type: "done", messages: added });
}
