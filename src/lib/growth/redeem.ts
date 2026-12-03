import "server-only";

import { deviceKey } from "@/lib/auth/device";
import { addressOf } from "@/lib/security/address";
import { supabase } from "@/lib/supabase";

import type { Utm } from "./utm";

/**
 * Everything growth does once an account is made (docs/accounts.md 17):
 * its install, its invite and its referral, in one database transaction
 * (growth_on_sign_up). The auth user is made through Supabase Auth, outside
 * any transaction the site holds, so this runs right after it, before the
 * browser is signed in, and is tried twice. A second failure is logged with
 * its code and the account stands; the admin can give the invite by hand.
 * It never changes what the sign up answers.
 */

export interface GrowthSnapshot {
  installId: string | null;
  invite: string | null;
  ref: string | null;
  utm: Utm | null;
}

export interface GrowthOutcome {
  source: "invite" | "referral" | "organic";
  invite: string | null;
  referral: "pending" | "blocked" | "unknown" | null;
}

export interface RedeemDb {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
}

const MISSING = new Set(["PGRST202", "42883"]);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function applyGrowth(
  userId: string,
  snap: GrowthSnapshot,
  deviceId: string | null,
  headers: Headers,
  db: RedeemDb = supabase(),
): Promise<GrowthOutcome | null> {
  const args = {
    p_user: userId,
    p_install: snap.installId,
    p_invite: snap.invite,
    p_referral: snap.ref,
    p_device_key: deviceId ? deviceKey(deviceId) : null,
    p_ip: addressOf(headers),
    p_utm: snap.utm ?? {},
  };
  let code = "unknown";
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await wait(200);
    try {
      const { data, error } = await db.rpc("growth_on_sign_up", args);
      if (!error) return (data as GrowthOutcome | null) ?? null;
      if (MISSING.has(error.code ?? "")) return null;
      code = error.code ?? "unknown";
    } catch {
      code = "threw";
    }
  }
  console.error("growth redeem failed", code);
  return null;
}
