"use server";

import { adminAction, check, done, refused, type AdminResult } from "@/lib/admin/action";
import { cleanText } from "@/lib/admin/invite-rows";
import { supabase } from "@/lib/supabase";

/**
 * The admin referral review (docs/accounts.md 17): void a referral (a paid
 * one is taken back from the ledger) or restore one (a voided one goes back
 * to where it stood; a blocked one is let through and paid when it
 * qualifies).
 */

const GONE = "That referral is gone. Reload the page.";
const referralId = (raw: unknown): number | null => {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

export async function voidReferral(id: number, form: FormData): Promise<AdminResult> {
  return adminAction("voidReferral", async () => {
    const row = referralId(id);
    if (!row) return refused(GONE);
    const { data, error } = await supabase().rpc("growth_admin_void_referral", { p_id: row, p_note: cleanText(form.get("note"), 200) });
    check(error, "growth_admin_void_referral");
    if (data === "voided") return done("Voided. Any credit it paid is taken back.");
    return refused(data === "already" ? "That referral is already voided." : GONE);
  });
}

const RESTORED: Record<string, string> = {
  pending: "Restored. It waits for the friend to qualify.",
  rewarded: "Restored. The credit is paid.",
  qualified: "Restored. It qualified with no credit.",
  blocked: "Restored to blocked, as it was.",
  expired: "Restored to expired, as it was.",
};

export async function restoreReferral(id: number): Promise<AdminResult> {
  return adminAction("restoreReferral", async () => {
    const row = referralId(id);
    if (!row) return refused(GONE);
    const { data, error } = await supabase().rpc("growth_admin_restore_referral", { p_id: row });
    check(error, "growth_admin_restore_referral");
    const answer = RESTORED[String(data)];
    if (answer) return done(answer);
    return refused(data === "not_restorable" ? "Only a voided or blocked referral can be restored." : GONE);
  });
}
