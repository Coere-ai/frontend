/**
 * Reset everything for one account (docs/admin.md 5.3): the words every
 * screen shows, the state the account page reads, and the server action's
 * steps with its reads and writes handed in, so the tests drive them.
 * Pure: no server imports, so the terminal and the assistant use it too.
 *
 * Everything Reset memory does, plus the saved chats: the server deletes
 * its memory copy, keyed call answers and thin v4 chat, memory and build
 * rows, and gives the free first build again (reset_account_everything,
 * migration 20261214000000_full_reset), then removes the Storage files. The
 * extension sees the new stamp in GET /api/v1/account, wipes its saved
 * chats, memory, memory choices and first run, opens onboarding and says
 * it applied it.
 */

import type { AdminResult } from "./action";
import type { MemoryResetState, ResetStatus } from "./memory-reset";

/** What goes and what stays, one short line each, as the confirm, the terminal and the assistant card show them. */
export const FULL_RESET_LINES: readonly string[] = [
  "Goes: every saved chat and the memory, on coere.ai and in their browser, with forgotten facts, blocked topics and left out chats. Coere opens onboarding, and the free first build opens again.",
  "Stays: the account, sign in, plan, devices, settings, spend and usage.",
];

/** The account's full reset as GET /api/admin/users/<id> answers it, shaped as Reset memory's. */
export type FullResetState = MemoryResetState;

/** Where the account's last full reset stands. */
export function fullResetStatus(s: FullResetState | null | undefined): ResetStatus {
  if (!s?.at) return "none";
  return s.appliedAt ? "applied" : "waiting";
}

/** The status line under Reset everything. */
export const FULL_RESET_STATUS_WORDS: Record<Exclude<ResetStatus, "none">, string> = {
  waiting: "Everything reset, waiting for the extension",
  applied: "Reset applied",
};

const nameOf = (a: { id: string; username: string | null }): string => a.username ?? a.id;

/** The confirm's title. */
export const fullResetTitle = (a: { id: string; username: string | null }): string => `Reset everything of ${nameOf(a)}?`;

export const NOT_CONFIRMED = "Confirm the reset first.";
export const GONE = "That account is gone. Reload the page.";
export const TOO_SOON = "This account was reset under a minute ago.";
export const NEEDS_MIGRATION = "Reset everything needs migration 20261214000000_full_reset.";
const FAILED = "That did not work. Try again in a minute.";

/** The security log's reason line: the action and the account id. Never an email. */
export const fullResetReason = (userId: string): string => `Everything reset by an admin: account ${userId}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the server action reaches, handed in so the tests can stand in for it. */
export interface FullResetDeps {
  /** The account's id, username and organization, or null when there is none. */
  read(userId: string): Promise<{ id: string; username: string | null; orgId: string | null } | null>;
  /** reset_account_everything: its answer, or "missing" before the migration. */
  reset(userId: string): Promise<"ok" | "not_found" | "too_soon" | "missing">;
  /** Removes the Storage files: the memory copy, its index, anything staged, the live memory files, every chat body, and the organization part. */
  removeFiles(userId: string, orgId: string | null): Promise<void>;
  /** Writes the security event `admin_reset_everything` naming the account. */
  log(userId: string): Promise<unknown>;
}

/**
 * The reset's steps, after the admin session and the write limits
 * (adminAction): an explicit `confirm: true` (the admin pressed Reset
 * everything, answered y or chose Allow), a real account id, the database
 * step that deletes the rows and stamps the reset in one transaction, then
 * the files, then the event. The files go after the rows, so a failure
 * between leaves files no row points to, which nothing serves.
 */
export async function runFullReset(input: { userId: unknown; confirm: unknown }, deps: FullResetDeps): Promise<AdminResult> {
  if (input?.confirm !== true) return { ok: false, error: NOT_CONFIRMED };
  const userId = typeof input.userId === "string" ? input.userId.trim().toLowerCase() : "";
  if (!UUID.test(userId)) return { ok: false, error: GONE };
  const who = await deps.read(userId);
  if (!who) return { ok: false, error: GONE };
  const done = await deps.reset(userId);
  if (done === "missing") return { ok: false, error: NEEDS_MIGRATION };
  if (done === "not_found") return { ok: false, error: GONE };
  if (done === "too_soon") return { ok: false, error: TOO_SOON };
  if (done !== "ok") return { ok: false, error: FAILED };
  await deps.removeFiles(userId, who.orgId);
  await deps.log(userId);
  return { ok: true, notice: `Everything reset for ${nameOf(who)}. Waiting for the extension.` };
}
