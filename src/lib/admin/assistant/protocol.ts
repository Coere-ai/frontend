/**
 * What passes between the assistant's sidebar and its route. Client safe:
 * types and pure checks only.
 *
 * The browser keeps the conversation (as the API's own message shapes, so
 * thinking blocks go back unchanged) and posts all of it each turn. The
 * route answers with one JSON object per line:
 *
 * - `text`: a piece of the answer as it streams.
 * - `step`: a short line saying what the assistant is reading.
 * - `link`: a place in the panel the `open` tool pointed at.
 * - `proposal`: changes the assistant asks to make. Nothing runs: the
 *   sidebar shows each as a card, and only the admin's Allow runs the
 *   panel's own server action, with the admin's session.
 * - `done`: the turn's messages, to append to the conversation.
 * - `error`: a plain sentence.
 */

import type Anthropic from "@anthropic-ai/sdk";

import type { AudienceSpec } from "@/lib/email/campaign/audience";

export type AssistantMessage = Anthropic.Beta.BetaMessageParam;
export type ToolResult = Anthropic.Beta.BetaToolResultBlockParam;

/** The changes the assistant can ask for, each run by the panel's own server action once the admin allows it. */
export type ProposalRun =
  /** The admin's Allow on the card is the confirm; the action is sent `confirm: true`. */
  | { kind: "delete_account"; userId: string }
  /** Allow is the confirm here too; the action is sent `confirm: true`. */
  | { kind: "reset_memory"; userId: string }
  /** Allow is the confirm here too; the action is sent `confirm: true`. */
  | { kind: "reset_everything"; userId: string }
  | { kind: "set_account_status"; userId: string; status: "active" | "suspended" }
  | { kind: "block_address"; target: string; minutes: string; reason: string }
  | { kind: "unblock_address"; blockId: number }
  | { kind: "revoke_invite"; inviteId: number }
  | { kind: "void_referral"; referralId: number; note: string }
  | { kind: "restore_referral"; referralId: number }
  | { kind: "approve_access"; requestId: number; months: number | null }
  | {
      kind: "create_invite";
      fields: Record<string, string>;
    }
  // The email tools (email-tools.ts), run by the Email page's own actions.
  | { kind: "save_email_template"; fields: Record<string, string> }
  | { kind: "send_email_check"; templateId: string; to: string }
  /**
   * `confirm` is always empty as the assistant proposes it. Past 50
   * addresses the card asks the admin to type SEND (`typeToConfirm`), and
   * only what the admin typed goes to the action; the model can never fill
   * it in. `count` is the count the card showed: startCampaign refuses when
   * the audience it builds again is larger.
   */
  | { kind: "start_email_campaign"; templateId: string; audience: AudienceSpec; count: number; confirm: string; noun: "word" };

export interface Proposal {
  toolUseId: string;
  /** "Delete the account maya", "Block 203.0.113.7 for a day". */
  title: string;
  /** Exactly what will happen, a line each. */
  lines: string[];
  /** Deleting, suspending and blocking read as dangerous. */
  danger: boolean;
  run: ProposalRun;
  /** Where the thing lives in the panel, for a link on the card. */
  href?: string;
  /**
   * A word the admin must type on the card before Allow works (SEND for a
   * campaign past 50 addresses). The card starts it empty.
   */
  typeToConfirm?: string;
  /** An email template as it would be saved: the cleaned HTML, shown in the sandboxed preview frame (no scripts, no same origin). */
  preview?: { subject: string; preheader: string; html: string; postal: string };
}

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "step"; text: string }
  | { type: "link"; href: string; label: string }
  | { type: "proposal"; proposals: Proposal[]; results: ToolResult[]; messages: AssistantMessage[] }
  | { type: "done"; messages: AssistantMessage[] }
  | { type: "error"; error: string };

/** What the admin chose on a card, and what came of it, as the tool result the model reads. */
export function decisionResult(toolUseId: string, outcome: { allowed: false } | { allowed: true; ok: boolean; notice: string }): ToolResult {
  if (!outcome.allowed) {
    return { type: "tool_result", tool_use_id: toolUseId, is_error: true, content: "The admin chose Deny. Nothing was changed. Do not try this again unless the admin asks." };
  }
  return outcome.ok
    ? { type: "tool_result", tool_use_id: toolUseId, content: `The admin chose Allow and it is done: ${outcome.notice}` }
    : { type: "tool_result", tool_use_id: toolUseId, is_error: true, content: `The admin chose Allow, but the panel refused: ${outcome.notice}` };
}

/** Writes one event as a line of the stream. */
export const line = (e: StreamEvent): string => `${JSON.stringify(e)}\n`;

/** Reads a stream's lines as events, keeping a partial line for the next chunk. */
export function splitLines(buffer: string): { events: StreamEvent[]; rest: string } {
  const parts = buffer.split("\n");
  const rest = parts.pop() ?? "";
  const events: StreamEvent[] = [];
  for (const p of parts) {
    if (!p.trim()) continue;
    try {
      events.push(JSON.parse(p) as StreamEvent);
    } catch {
      // A broken line is skipped; the turn's done event carries the messages.
    }
  }
  return { events, rest };
}
