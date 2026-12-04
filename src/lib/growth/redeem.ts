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
 * With invite only off it never changes what the sign up answers; with it
 * on, sign-up-steps.ts reads the outcome and removes an account whose
 * invite did not redeem.
 *
 * While invite only is on, the sign up first takes one use of its invite
 * (claimInvite, growth_invite_claim in file 15) before the account is made,
 * gives it back if the account is not made (releaseInvite), and hands the
 * hold to applyGrowth, which redeems through growth_sign_up_settle so the
 * held use and the redemption are counted once.
 */

export interface GrowthSnapshot {
  installId: string | null;
  invite: string | null;
  ref: string | null;
  utm: Utm | null;
  /** The use of the invite this sign up holds (claimInvite), when it holds one. */
  hold?: string | null;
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

/**
 * Takes one use of the invite for this sign up, before its account is
 * made. claimed, or why not (unknown, revoked, used_up, expired); missing
 * before file 15 has section I, and error when the database did not answer.
 */
export type ClaimAnswer = "claimed" | "unknown" | "revoked" | "used_up" | "expired" | "missing" | "error";

const CLAIM_ANSWERS = new Set<ClaimAnswer>(["claimed", "unknown", "revoked", "used_up", "expired"]);

export async function claimInvite(code: string, hold: string, db: RedeemDb = supabase()): Promise<ClaimAnswer> {
  try {
    const { data, error } = await db.rpc("growth_invite_claim", { p_code: code, p_hold: hold });
    if (error) return MISSING.has(error.code ?? "") ? "missing" : "error";
    return CLAIM_ANSWERS.has(data as ClaimAnswer) ? (data as ClaimAnswer) : "error";
  } catch {
    return "error";
  }
}

/** Gives a held use back: the account was not made. Tried twice; a use left held goes back by itself after 30 minutes. */
export async function releaseInvite(hold: string, db: RedeemDb = supabase()): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { error } = await db.rpc("growth_invite_release", { p_hold: hold });
      if (!error || MISSING.has(error.code ?? "")) return;
    } catch {
      // Tried again below.
    }
  }
  console.error("invite hold not given back");
}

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
  // A held use is turned into the redemption in the same transaction (file 15, section I).
  const [fn, call] = snap.hold ? (["growth_sign_up_settle", { p_hold: snap.hold, ...args }] as const) : (["growth_on_sign_up", args] as const);
  let code = "unknown";
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await wait(200);
    try {
      const { data, error } = await db.rpc(fn, call);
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
