"use server";

import { revalidatePath } from "next/cache";

import { deleteAllowed, deleteLimiter, deleteUsageStatistics, saveUsageChoice, type LimitRpc, type UsageDb } from "@/lib/account/usage-choice";
import { getUser } from "@/lib/auth/user";
import { supabase, supabaseConfigured } from "@/lib/supabase";

import type { FormState } from "./actions";

/**
 * The usage statistics writes of /account (docs/accounts.md 7, privacy/P4).
 * Each checks the web session again and acts only on the signed in
 * person's own rows, with the secret key, as the backup switches do.
 */

const SIGNED_OUT = "You were signed out. Reload the page to sign in again.";
const UNAVAILABLE = "That did not work. Try again in a minute.";
const NOT_READY = "Usage statistics cannot be changed yet. Try again later.";

const db = () => supabase() as unknown as UsageDb;

/** Share or Do not share, from the form's `share` field ("on" or "off"). */
export async function setUsageSharing(_prev: FormState, form: FormData): Promise<FormState> {
  const user = await getUser();
  if (!user) return { error: SIGNED_OUT, notice: null };
  const share = form.get("share");
  if ((share !== "on" && share !== "off") || !supabaseConfigured()) return { error: UNAVAILABLE, notice: null };
  const saved = await saveUsageChoice(db(), user.id, share === "on");
  if (!saved.ok) return { error: saved.reason === "not_ready" ? NOT_READY : UNAVAILABLE, notice: null };
  revalidatePath("/account");
  return {
    error: null,
    notice: share === "on" ? "Coere shares usage statistics again from now on." : "Coere no longer shares usage statistics. What was kept stays until you delete it.",
  };
}

/** Delete my usage statistics: the person's rollups go, and the raw counts lose their name. */
export async function deleteUsageStats(): Promise<FormState> {
  const user = await getUser();
  if (!user) return { error: SIGNED_OUT, notice: null };
  if (!supabaseConfigured()) return { error: UNAVAILABLE, notice: null };
  const rpc: LimitRpc = (name, args) => supabase().rpc(name, args);
  if (!(await deleteAllowed({ rpc, limiter: deleteLimiter }, user.id))) return { error: "You did that three times today. Try again tomorrow.", notice: null };
  const done = await deleteUsageStatistics(db(), user.id);
  if (!done.ok) return { error: UNAVAILABLE, notice: null };
  revalidatePath("/account");
  return { error: null, notice: "Your usage statistics are deleted." };
}
