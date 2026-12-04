/**
 * Deleting an account from the admin panel (docs/admin.md 5). The deletion
 * itself is the self service one, `deleteAccount` in
 * src/lib/account/delete-account.ts, so an admin delete and a person's own
 * Delete account leave the same state. This file holds what both the
 * screens and the server share: the lines that say what goes, the question
 * the screens ask, and the steps of the server action with its reads and
 * writes handed in, so the tests drive them. Pure: no server imports, so the
 * terminal and the quick security panel use it too.
 */

import type { AdminResult } from "./action";

/** What the deletion screens read about the account, from GET /api/admin/users/<id>/deletion. */
export interface DeletionPreview {
  id: string;
  username: string | null;
  /** The real email, or null for none or an older account's placeholder. Never logged. */
  email: string | null;
  displayName: string | null;
  plan: string;
  liveDevices: number;
  org: { name: string; role: "admin" | "member"; admins: number; members: number } | null;
  /** What goes, one short line each. */
  lines: string[];
  /** Set when the deletion would be refused, with the reason in plain words. */
  refusal: string | null;
}

export const LAST_ADMIN = "This account is the only admin of its organization. Make another member an admin first, then delete it.";
export const NOT_CONFIRMED = "Confirm the deletion first.";
export const GONE = "That account is gone. Reload the page.";

/** The name a screen calls the account by: its username, else its display name, else its id. */
export function accountName(a: { id: string; username: string | null; displayName?: string | null }): string {
  return a.username ?? a.displayName ?? a.id;
}

/** The terminal's question, as every other change asks. */
export const deleteQuestion = (a: { id: string; username: string | null; displayName?: string | null }) => `Delete ${accountName(a)}? [y/N]`;

/** The self delete's rule (src/lib/org/roles.ts mayLeave): the last admin of an organization stays until another is named. */
export function refusalFor(org: DeletionPreview["org"]): string | null {
  return org && org.role === "admin" && org.admins <= 1 ? LAST_ADMIN : null;
}

/** What a deletion removes, in the words every screen shows. */
export function removalLines(p: Pick<DeletionPreview, "id" | "username" | "displayName" | "liveDevices" | "org">): string[] {
  const name = p.username ?? p.displayName ?? "this account";
  const lines = [
    `Deletes ${name} (${p.id}) for good.`,
    "Its profile, settings, plan, credit and totals go.",
    p.liveDevices > 0 ? `Its ${p.liveDevices} live ${p.liveDevices === 1 ? "device is" : "devices are"} disconnected.` : "It has no connected device.",
    "Its memory copy and every file in its folder on coere.ai go.",
  ];
  if (p.org) lines.push(`It leaves ${p.org.name}, and its part of the shared memory goes.`);
  lines.push("Its usage statistics go. Growth and referral counts keep their numbers.");
  lines.push("Coere keeps the person's chats in each browser.");
  return lines;
}

/** The security log's reason line for an admin delete: the action and the account id. Never an email. */
export function deletionReason(userId: string): string {
  return `Deleted by an admin: account ${userId}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the server action reaches, handed in so the tests can stand in for it. */
export interface DeletionDeps {
  /** The account's id and username, or null when there is none. */
  read(userId: string): Promise<{ id: string; username: string | null } | null>;
  /** The self service deletion (src/lib/account/delete-account.ts). */
  remove(userId: string): Promise<{ ok: true } | { ok: false; reason: "last_admin" | "unavailable" }>;
  /** Writes the security event (`account_deleted`, route /admin, with deletionReason). */
  log(userId: string): Promise<unknown>;
}

/**
 * The admin delete's steps, after the admin session and the write limit
 * (adminAction): an explicit `confirm: true` (the admin pressed Delete
 * account or answered y), a real account id, the self service deletion,
 * then the security event.
 */
export async function runAdminDeletion(input: { userId: unknown; confirm: unknown }, deps: DeletionDeps): Promise<AdminResult> {
  if (input?.confirm !== true) return { ok: false, error: NOT_CONFIRMED };
  const userId = typeof input.userId === "string" ? input.userId.trim() : "";
  if (!UUID.test(userId)) return { ok: false, error: GONE };
  const who = await deps.read(userId);
  if (!who) return { ok: false, error: GONE };
  const done = await deps.remove(userId);
  if (!done.ok) return { ok: false, error: done.reason === "last_admin" ? LAST_ADMIN : "That did not work. Try again in a minute." };
  await deps.log(userId);
  return { ok: true, notice: `Deleted ${who.username ?? "the account"}.` };
}
