import "server-only";

import { supabase, supabaseConfigured } from "@/lib/supabase";

import { newReferralCode } from "./codes";
import { readAccountView, type AccountGrowth } from "./account-view-core";

export { type AccountGrowth } from "./account-view-core";

/**
 * What /account shows of growth (docs/accounts.md 17): the person's plan
 * and live grant, their referral code (made on first look, up to 5 tries
 * at a free one), its figures and the credit balance. Null before
 * migration 20261210000000_growth, and the page leaves both parts out.
 */
export async function loadAccountGrowth(userId: string): Promise<AccountGrowth | null> {
  if (!supabaseConfigured()) return null;
  const db = supabase();
  try {
    const first = await db.rpc("growth_account_view", { p_user: userId });
    if (first.error) {
      if (first.error.code !== "PGRST202" && first.error.code !== "42883") console.error("growth_account_view failed", first.error.code);
      return null;
    }
    let view = readAccountView(first.data);
    if (!view) return null;
    if (!view.code) {
      for (let tries = 0; tries < 5 && !view.code; tries++) {
        const made = await db.rpc("growth_referral_code", { p_user: userId, p_candidate: newReferralCode() });
        if (made.error) break;
        if (typeof made.data === "string") view = { ...view, code: made.data };
      }
    }
    return view;
  } catch {
    return null;
  }
}
