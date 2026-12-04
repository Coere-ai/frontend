"use server";

import { adminAction, check, done, refused, type AdminResult } from "@/lib/admin/action";
import { findAccount } from "@/lib/admin/find-account";
import { cleanText, inviteLink, readInviteInput } from "@/lib/admin/invite-rows";
import { newInviteCode } from "@/lib/growth/codes";
import { saveInviteLock } from "@/lib/growth/invite-lock-store";
import { supabase } from "@/lib/supabase";

/**
 * What the operator does on /admin/custom (docs/accounts.md 17): make a
 * personal invite link, edit its notes, revoke it, and give it to an
 * existing account by hand. Each re-checks the admin session and the input
 * before it writes, and logs nothing but an error's code. A code is never
 * written to a log; the full link goes back to this page alone.
 */

export type InviteMade = AdminResult & { link?: string };

const GONE = "That invite is gone. Reload the page.";
const NOT_YET = "Run migration 14 to make invites.";
const isMissingTable = (code: string | undefined) => code === "42P01" || code === "PGRST205" || code === "PGRST202";
const inviteId = (raw: unknown): number | null => {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

export async function createInvite(form: FormData): Promise<InviteMade> {
  return adminAction("createInvite", async () => {
    const read = readInviteInput((name) => form.get(name), new Date().toISOString().slice(0, 10));
    if (!read.ok) return refused(read.error);
    const i = read.input;
    for (let tries = 0; tries < 3; tries++) {
      const code = newInviteCode();
      const { data, error } = await supabase()
        .from("growth_invites")
        .insert({
          code,
          name: i.name,
          note: i.note,
          company: i.company,
          plan_id: i.planId,
          grant_months: i.grantMonths,
          grant_until: i.grantUntil,
          ceiling_micros: i.ceilingMicros,
          expires_at: new Date(Date.now() + i.linkDays * 86_400_000).toISOString(),
          max_uses: i.maxUses,
          admin_note: i.adminNote,
          lang: i.lang,
        })
        .select("id")
        .single();
      if (error?.code === "23505") continue;
      if (error && isMissingTable(error.code)) return refused(NOT_YET);
      check(error, "growth_invites insert");
      const made: InviteMade = { ok: true, notice: `Send it to ${i.name}. You can copy it again from the list.`, id: String(data?.id ?? ""), link: inviteLink(code) };
      return made;
    }
    throw new Error("growth_invites insert: no free code");
  });
}

/** The three notes only: the personal note, the company or role line, and the admin note. */
export async function editInvite(id: number, form: FormData): Promise<AdminResult> {
  return adminAction("editInvite", async () => {
    const row = inviteId(id);
    if (!row) return refused(GONE);
    const { data, error } = await supabase()
      .from("growth_invites")
      .update({
        note: cleanText(form.get("note"), 600, true),
        company: cleanText(form.get("company"), 80),
        admin_note: cleanText(form.get("adminNote"), 600, true),
        updated_at: new Date().toISOString(),
      })
      .eq("id", row)
      .select("id");
    check(error, "growth_invites update");
    return data?.length ? done("Notes saved.") : refused(GONE);
  });
}

/** Ends the link. A plan it already gave stays. */
export async function revokeInvite(id: number): Promise<AdminResult> {
  return adminAction("revokeInvite", async () => {
    const row = inviteId(id);
    if (!row) return refused(GONE);
    const now = new Date().toISOString();
    const { data, error } = await supabase().from("growth_invites").update({ revoked_at: now, updated_at: now }).eq("id", row).is("revoked_at", null).select("id");
    check(error, "growth_invites update");
    return data?.length ? done("Revoked. The link no longer works. A plan it already gave stays.") : refused("That invite is already revoked or gone.");
  });
}

const GIVE_ANSWER: Record<string, string> = {
  redeemed: "Given. The account is on the invite's plan now.",
  has_grant: "That account already has a free plan. To end it, open the account in Users and save a plan in its Plan card. Then give the invite again.",
  used_up: "That invite has no uses left.",
  expired: "That invite has expired.",
  revoked: "That invite is revoked.",
  unknown: GONE,
};

/** Gives the invite to an existing account, as if it had signed up with it. */
export async function giveInvite(id: number, form: FormData): Promise<AdminResult> {
  return adminAction("giveInvite", async () => {
    const row = inviteId(id);
    if (!row) return refused(GONE);
    const found = await findAccount(form.get("username"));
    if (!found.ok) return refused(found.error);
    const { data, error } = await supabase().rpc("growth_admin_give_invite", { p_invite: row, p_user: found.id });
    if (error && isMissingTable(error.code)) return refused(NOT_YET);
    check(error, "growth_admin_give_invite");
    const answer = GIVE_ANSWER[String(data)] ?? GONE;
    return data === "redeemed" ? done(`${answer} (${found.name})`) : refused(answer);
  });
}

/**
 * Invite only (docs/accounts.md 3.1.5): while it is on, a new account
 * needs a live personal invite. It asks first on the page and in the
 * terminal, so the action refuses without `confirmed`. Counted against the
 * tighter console limit, as the spend ceiling is, and written to the
 * server log with the new state only. Existing accounts are not touched.
 */
export async function setInviteLock(on: boolean, confirmed: boolean): Promise<AdminResult> {
  return adminAction("setInviteLock", async () => {
    if (typeof on !== "boolean") return refused("Reload the page and try again.");
    if (confirmed !== true) return refused("Confirm the change first.");
    await saveInviteLock(on);
    console.info(`[admin] invite only turned ${on ? "on" : "off"}`);
    return done(
      on
        ? "Invite only is on. New accounts need a personal invite link. Existing accounts are not affected. It reaches every server within 10 seconds."
        : "Invite only is off. Anyone with Coere installed can make an account. It reaches every server within 10 seconds.",
    );
  }, { limit: "admin_security.ip" });
}
