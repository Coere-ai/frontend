import "server-only";

import { cookies } from "next/headers";

import { deviceSubject, hitLimit, isLifted, limitKey, peekLimit, refundLimit } from "@/lib/security/limit";
import { supabase, supabaseConfigured } from "@/lib/supabase";

import { mintDevice, readDevice } from "./device-id";
import { authSecret } from "./secret";
import { DEVICE_ACCOUNTS_DEFAULT, type GateDeps } from "./sign-up-gate";

/**
 * This browser as a device (docs/accounts.md 3.2, 3.3): a signed, HttpOnly
 * cookie with a random id, kept 400 days. It decides accounts per browser
 * and which devices an account trusts, so a sign in there needs no email
 * code. The database only ever sees the id's keyed hash, the same key an
 * operator's lift on the Security page names.
 */

export const DEVICE_COOKIE = "coere_device";

const deviceCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 400 * 24 * 60 * 60,
};

/** The device id this browser holds, if this server signed it. */
export async function currentDevice(): Promise<string | null> {
  const secret = authSecret();
  if (!secret) return null;
  return readDevice(secret, (await cookies()).get(DEVICE_COOKIE)?.value);
}

/** The device id, made and set now when the browser has none. Only a Server Function may call it. Null with no server secret. */
export async function ensureDevice(): Promise<string | null> {
  const secret = authSecret();
  if (!secret) return null;
  const jar = await cookies();
  const held = readDevice(secret, jar.get(DEVICE_COOKIE)?.value);
  if (held) return held;
  const made = mintDevice(secret);
  jar.set(DEVICE_COOKIE, made.cookie, deviceCookieOptions);
  return made.id;
}

export const deviceKey = (id: string): string => limitKey(deviceSubject(id));

const MISSING = new Set(["PGRST202", "42883", "PGRST205", "42P01"]);

/** Thrown when migration 20261203100000_email_auth has not run, so the steps can say email is not set up. */
export class EmailMigrationMissing extends Error {
  constructor() {
    super("email auth migration not run");
  }
}

/** True for PostgREST's and Postgres's "no such function or table". */
export const migrationMissing = (code: string | undefined): boolean => MISSING.has(code ?? "");

/** "missing" when the email auth migration has not run yet. */
export async function deviceTrusted(userId: string, deviceId: string): Promise<boolean | "missing"> {
  if (!supabaseConfigured()) return "missing";
  const { data, error } = await supabase().rpc("device_trusted", { p_user: userId, p_device_key: deviceKey(deviceId) });
  if (error) {
    if (MISSING.has(error.code ?? "")) return "missing";
    throw new Error(`device trust read failed (${error.code})`);
  }
  return data === true;
}

/** Trusts the device for 30 days of use, after a right code or a sign in on a device still trusted. Never throws. */
export async function trustDevice(userId: string, deviceId: string): Promise<void> {
  try {
    const { error } = await supabase().rpc("device_trust", { p_user: userId, p_device_key: deviceKey(deviceId) });
    if (error) console.error("device not trusted", error.code);
  } catch {
    console.error("device not trusted");
  }
}

/** Forgets every device the account trusts, after a password reset. */
export async function forgetDevices(userId: string): Promise<void> {
  const { error } = await supabase().rpc("device_trust_clear", { p_user: userId });
  if (error) throw new Error(`trusted devices not cleared (${error.code})`);
}

/** The database behind sign-up-gate.ts. */
export const gateDeps: GateDeps = {
  async deviceTaken(deviceId) {
    const { data, error } = await supabase().rpc("device_sign_up_taken", { p_device_key: deviceKey(deviceId) });
    if (error && migrationMissing(error.code)) throw new EmailMigrationMissing();
    if (error) throw new Error(`device sign up read failed (${error.code})`);
    return data === true;
  },
  isLifted,
  peekDay: async (subject) => (await peekLimit("sign_up.ip_day", subject)).hits,
  takeDay: async (subject) => (await hitLimit("sign_up.ip_day", subject)).allowed,
  giveBackDay: (subject) => refundLimit("sign_up.ip_day", subject),
};

/** Live accounts one browser may have made (device_sign_up_limit()); the default when the database cannot say. */
export async function deviceAccountLimit(): Promise<number> {
  try {
    const { data, error } = await supabase().rpc("device_sign_up_limit");
    return !error && typeof data === "number" && data >= 1 ? data : DEVICE_ACCOUNTS_DEFAULT;
  } catch {
    return DEVICE_ACCOUNTS_DEFAULT;
  }
}

/** Marks the device as having made the account. False when another sign up from it won the race. */
export async function claimDeviceSignUp(deviceId: string, userId: string, lifted: boolean): Promise<boolean> {
  const { data, error } = await supabase().rpc("device_sign_up_claim", { p_device_key: deviceKey(deviceId), p_user: userId, p_lifted: lifted });
  if (error) throw new Error(`device sign up not marked (${error.code})`);
  return data === true;
}

