import "server-only";

import { supabase, supabaseConfigured } from "@/lib/supabase";

import { INVITE_LOCK_KEY, INVITE_LOCK_OFF, readInviteLock, type InviteLockSetting } from "./invite-lock";

/**
 * The invite only switch in site_settings (invite-lock.ts), read with the
 * secret key. Sign up reads it through a 10 second cache per server
 * instance, so a sign up costs no extra read most of the time and a change
 * reaches every instance within 10 seconds; the instance that saved it
 * knows at once. Without Supabase, or before anyone saved it, it is off.
 * A read that fails keeps the last value this instance read, and with none
 * reads as on: an admin may have turned it on on purpose, and a database
 * that cannot answer cannot make an account either.
 */

const KEEP_MS = 10_000;

let cached: { setting: InviteLockSetting; readAt: number } | null = null;

async function readRow(): Promise<{ setting: InviteLockSetting; stored: boolean }> {
  const { data, error } = await supabase().from("site_settings").select("value").eq("key", INVITE_LOCK_KEY).maybeSingle<{ value: unknown }>();
  if (error) throw new Error(`site_settings read: ${error.code ?? "unknown"}`);
  return { setting: data ? readInviteLock(data.value) : INVITE_LOCK_OFF, stored: Boolean(data) };
}

/** For sign up: whether new accounts need an invite now. */
export async function inviteLockOn(): Promise<boolean> {
  if (!supabaseConfigured()) return false;
  if (cached && Date.now() - cached.readAt < KEEP_MS) return cached.setting.on;
  try {
    const { setting } = await readRow();
    cached = { setting, readAt: Date.now() };
    return setting.on;
  } catch (err) {
    console.error("[invite lock] read failed:", err instanceof Error ? err.message : "unknown");
    return cached?.setting.on ?? true;
  }
}

export type AdminInviteLock = InviteLockSetting & { stored: boolean };

/** For the admin pages and the terminal: read fresh. Throws when the read fails. */
export async function loadInviteLock(): Promise<AdminInviteLock> {
  const { setting, stored } = await readRow();
  cached = { setting, readAt: Date.now() };
  return { ...setting, stored };
}

/** Stores the switch. The caller has checked the admin session and the confirmation. */
export async function saveInviteLock(on: boolean): Promise<InviteLockSetting> {
  const changedAt = new Date().toISOString();
  const setting: InviteLockSetting = { on, changedAt };
  const { error } = await supabase()
    .from("site_settings")
    .upsert({ key: INVITE_LOCK_KEY, value: setting, updated_at: changedAt }, { onConflict: "key" });
  if (error) throw new Error(`site_settings save: ${error.code ?? "unknown"}`);
  cached = { setting, readAt: Date.now() };
  return setting;
}
