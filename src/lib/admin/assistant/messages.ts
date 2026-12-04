/**
 * The conversation the browser posts, checked before it goes anywhere. The
 * browser keeps it, so the route takes nothing on trust: roles, block types
 * and sizes are held to what a real conversation from the sidebar holds,
 * and the newest user text is cut to a sensible length. Blocks the API
 * wrote (thinking, tool use, fallback) pass through unchanged, since the
 * API checks them itself and needs them back as they were. Pure.
 */

import type { AssistantMessage } from "./protocol";

export const MAX_MESSAGES = 120;
export const MAX_BODY_BYTES = 600_000;
export const MAX_QUESTION = 4_000;

const USER_BLOCKS = new Set(["text", "tool_result"]);
const ASSISTANT_BLOCKS = new Set(["text", "thinking", "redacted_thinking", "tool_use", "fallback"]);

export type Checked = { ok: true; messages: AssistantMessage[] } | { ok: false; error: string };

export function checkMessages(raw: unknown): Checked {
  if (!raw || typeof raw !== "object" || !Array.isArray((raw as { messages?: unknown }).messages)) return { ok: false, error: "Send the conversation." };
  const list = (raw as { messages: unknown[] }).messages;
  if (!list.length) return { ok: false, error: "Ask something first." };
  if (list.length > MAX_MESSAGES) return { ok: false, error: "This chat is long. Clear it and ask again." };
  for (const [i, m] of list.entries()) {
    if (!m || typeof m !== "object") return { ok: false, error: "The conversation could not be read." };
    const { role, content } = m as { role?: unknown; content?: unknown };
    if (role !== "user" && role !== "assistant") return { ok: false, error: "The conversation could not be read." };
    if (i === 0 && role !== "user") return { ok: false, error: "The conversation could not be read." };
    if (!Array.isArray(content) || !content.length) return { ok: false, error: "The conversation could not be read." };
    const allowed = role === "user" ? USER_BLOCKS : ASSISTANT_BLOCKS;
    for (const b of content) {
      const type = (b as { type?: unknown } | null)?.type;
      if (typeof type !== "string" || !allowed.has(type)) return { ok: false, error: "The conversation could not be read." };
      if (type === "text" && role === "user" && typeof (b as { text?: unknown }).text !== "string") return { ok: false, error: "The conversation could not be read." };
      if (type === "text" && role === "user" && (b as { text: string }).text.length > MAX_QUESTION) return { ok: false, error: `Keep a question under ${MAX_QUESTION} characters.` };
    }
  }
  const last = list[list.length - 1] as { role: string };
  if (last.role !== "user") return { ok: false, error: "Ask something first." };
  return { ok: true, messages: list as AssistantMessage[] };
}

/** The act tools the admin decided on in the newest message, for the server log: the tool and whether it was allowed. No ids, no names. */
export function decisionsIn(messages: AssistantMessage[], isAct: (name: string) => boolean): { tool: string; allowed: boolean }[] {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user" || !Array.isArray(last.content)) return [];
  const names = new Map<string, string>();
  for (const m of messages) {
    if (m.role !== "assistant" || !Array.isArray(m.content)) continue;
    for (const b of m.content) if (b.type === "tool_use") names.set(b.id, b.name);
  }
  const out: { tool: string; allowed: boolean }[] = [];
  for (const b of last.content) {
    if (b.type !== "tool_result") continue;
    const tool = names.get(b.tool_use_id);
    if (!tool || !isAct(tool)) continue;
    const content = typeof b.content === "string" ? b.content : "";
    out.push({ tool, allowed: content.startsWith("The admin chose Allow") });
  }
  return out;
}
