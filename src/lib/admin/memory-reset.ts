/**
 * Reset memory for one account (docs/admin.md 5.2): the words every screen
 * shows, the state the account page reads, and the server action's steps
 * with its reads and writes handed in, so the tests drive them. Pure: no
 * server imports, so the terminal and the assistant use it too.
 *
 * The server deletes its copies of the account's memory and gives the
 * free first build again (reset_account_memory, migration 16 section M,
 * which file 17's T15c widens to thin v4's live memory, keyed calls,
 * waiting page writes, run and lease), then removes the Storage files, the live memory files and
 * the organization part. The extension
 * sees the new stamp in GET /api/v1/account, wipes its own memory, shows
 * the first run's Start again and says it applied it.
 */

import type { AdminResult } from "./action";

/** What goes and what stays, one short line each, as the confirm, the terminal and the assistant card show them. */
export const RESET_LINES: readonly string[] = [
  "Goes: the memory copy on coere.ai, its build checkpoints and the memory in their browser. A running build stops. The free first build opens again.",
  "Stays: the account, plan, devices, saved chats, settings, spend and usage.",
];

/** The account's reset as GET /api/admin/users/<id> answers it. Null before migration 16 runs. */
export interface MemoryResetState {
  /** When an admin last reset it, or null for never. */
  at: string | null;
  /** When the extension said it applied that reset, or null while it waits. */
  appliedAt: string | null;
}

export type ResetStatus = "none" | "waiting" | "applied";

/** Where the account's last reset stands. */
export function resetStatus(s: MemoryResetState | null | undefined): ResetStatus {
  if (!s?.at) return "none";
  return s.appliedAt ? "applied" : "waiting";
}

/** The status line under Reset memory. */
export const RESET_STATUS_WORDS: Record<Exclude<ResetStatus, "none">, string> = {
  waiting: "Memory reset, waiting for the extension",
  applied: "Reset applied",
};

/** The name a screen calls the account by: its username, else its id. */
export const resetName = (a: { id: string; username: string | null }): string => a.username ?? a.id;

/** The confirm's title. */
export const resetTitle = (a: { id: string; username: string | null }): string => `Reset the memory of ${resetName(a)}?`;

export const NOT_CONFIRMED = "Confirm the reset first.";
export const GONE = "That account is gone. Reload the page.";
export const TOO_SOON = "This memory was reset under a minute ago.";
export const NEEDS_MIGRATION = "Reset memory needs migration 20261212000000_dev_round, section M.";
const FAILED = "That did not work. Try again in a minute.";

/** The security log's reason line: the action and the account id. Never an email. */
export const resetReason = (userId: string): string => `Memory reset by an admin: account ${userId}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the server action reaches, handed in so the tests can stand in for it. */
export interface ResetDeps {
  /** The account's id, username and organization, or null when there is none. */
  read(userId: string): Promise<{ id: string; username: string | null; orgId: string | null } | null>;
  /** reset_account_memory: its answer, or "missing" before migration 16. */
  reset(userId: string): Promise<"ok" | "not_found" | "too_soon" | "missing">;
  /** Removes the Storage files (the copy, its index, anything staged) and the account's part of its organization's graph. */
  removeFiles(userId: string, orgId: string | null): Promise<void>;
  /** Writes the security event `admin_reset_memory` naming the account. */
  log(userId: string): Promise<unknown>;
}

/**
 * The reset's steps, after the admin session and the write limits
 * (adminAction): an explicit `confirm: true` (the admin pressed Reset
 * memory, answered y or chose Allow), a real account id, the database step
 * that deletes the rows and stamps the reset in one transaction, then the
 * files, then the event. The files go after the rows, so a failure between
 * leaves files no row points to, which nothing serves.
 */
export async function runMemoryReset(input: { userId: unknown; confirm: unknown }, deps: ResetDeps): Promise<AdminResult> {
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
  return { ok: true, notice: `Memory reset for ${resetName(who)}. Waiting for the extension.` };
}
