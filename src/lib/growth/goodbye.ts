import { parseInstallId } from "./install-id";

/**
 * The goodbye form's input (docs/accounts.md 17): the install id from the
 * page's address, one of six reasons, and a short note, trimmed, with
 * control characters dropped, at most 300 characters. Pure.
 */

export const UNINSTALL_REASONS = ["did_not_use", "not_working", "privacy", "slow", "switched", "other"] as const;
export type UninstallReason = (typeof UNINSTALL_REASONS)[number];

export function readGoodbye(get: (name: string) => unknown): { ok: true; installId: string; reason: UninstallReason; note: string | null } | { ok: false; why: "install" | "reason" } {
  const id = parseInstallId(get("i"));
  if (!id) return { ok: false, why: "install" };
  const reason = String(get("reason") ?? "");
  if (!(UNINSTALL_REASONS as readonly string[]).includes(reason)) return { ok: false, why: "reason" };
  const raw = typeof get("note") === "string" ? (get("note") as string) : "";
  const note = raw.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
  return { ok: true, installId: id.id, reason: reason as UninstallReason, note: note || null };
}
