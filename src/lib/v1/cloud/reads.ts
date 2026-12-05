import { LIMITS, type LimitAnswer, type LimitName } from "@/lib/security/limit-core";

import type { CloudRouteId } from "./routes";

/**
 * Bulk reads of saved chats (coere-v2 docs/design/v4-thin.md 11): "a
 * security event when one account's reads pass a day's bound, and when
 * total body reads pass a fleet bound". A body read is a call that answers
 * a stored chat's text: `/transfer`, and `/app/call` with a method that
 * returns a chat or a piece of one. Search, Recall and importing answer
 * snippets and memory, not bodies, so they are not counted.
 *
 * Each read counts in two marks of the shared limiter, per account and for
 * every account together, a UTC day each. A mark never refuses: the call
 * goes on, and the one read that passes the bound writes cloud_bulk_read.
 * Pure, so the tests pin which calls count and when the event fires.
 */

/** The `/app/call` methods that answer a stored chat's text. */
export const BODY_READ_METHODS: ReadonlySet<string> = new Set(["getConversation", "getRawJson", "passage", "memory.quote"]);

/** The account's mark and the fleet's, in LIMITS. */
export const READ_MARKS = { account: "cloud.reads.user_day", fleet: "cloud.reads.all_day" } as const satisfies Record<string, LimitName>;

/** The fleet's one subject: every account's reads count together. */
export const FLEET_SUBJECT = "all:cloud";

/** True for a call that reads a chat body. A body that does not parse counts as no read: apps/cloud refuses it. */
export function readsBody(id: CloudRouteId, body: Uint8Array): boolean {
  if (id === "transfer") return true;
  if (id !== "appCall" || body.byteLength === 0) return false;
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(body));
    return typeof v === "object" && v !== null && BODY_READ_METHODS.has(String((v as { method?: unknown }).method));
  } catch {
    return false;
  }
}

/** True on the one read that passes a mark's bound, so the event is written once a window. */
export function passedBound(name: LimitName, answer: LimitAnswer): boolean {
  return answer.hits === LIMITS[name].max + 1;
}
