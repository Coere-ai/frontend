import "server-only";

import { supabase, supabaseConfigured } from "@/lib/supabase";

/**
 * When the operator last signed out of /admin, kept in site_settings
 * (`admin.signed_out_at`, epoch milliseconds), so a copied admin cookie
 * stops working at sign out on every server instance, not only when it
 * expires. Each instance keeps the value a few seconds, so a check costs
 * no database read per request; this instance learns its own sign out at
 * once. Before the row exists, or without Supabase, nothing is revoked.
 */

const KEY = "admin.signed_out_at";
const KEEP_MS = 10_000;

let cached: { at: number; readAt: number } | null = null;

/** The last sign out, epoch milliseconds; 0 when there is none or the read fails. */
export async function adminSignedOutAt(): Promise<number> {
  if (cached && Date.now() - cached.readAt < KEEP_MS) return cached.at;
  if (!supabaseConfigured()) return 0;
  const { data, error } = await supabase().from("site_settings").select("value").eq("key", KEY).maybeSingle<{ value: { at?: unknown } }>();
  if (error) {
    console.error("admin sign out read failed", error.code);
    return cached?.at ?? 0;
  }
  const at = typeof data?.value?.at === "number" && Number.isFinite(data.value.at) ? data.value.at : 0;
  cached = { at, readAt: Date.now() };
  return at;
}

/** Records a sign out now, which ends every admin session issued before it. */
export async function recordAdminSignOut(): Promise<void> {
  const at = Date.now();
  cached = { at, readAt: at };
  if (!supabaseConfigured()) return;
  const { error } = await supabase()
    .from("site_settings")
    .upsert({ key: KEY, value: { at }, updated_at: new Date(at).toISOString() }, { onConflict: "key" });
  if (error) console.error("admin sign out not recorded", error.code);
}
