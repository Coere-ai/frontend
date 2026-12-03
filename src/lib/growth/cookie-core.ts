import { seal, unseal } from "../auth/seal";
import { INVITE_CODE, REFERRAL_CODE } from "./codes";
import { cleanUtm, type Utm } from "./utm";

/**
 * The growth cookie's value (docs/accounts.md 2): the invite or the
 * friend's referral a person opened, and the campaign their link named, so
 * they survive the trip to the Chrome Web Store and back. Sealed with
 * AES-256-GCM under its own label, so it can be neither read nor changed in
 * the browser. Pure, apart from next/headers, so the tests run it.
 */

export const GROWTH_COOKIE = "coere_growth";
export const GROWTH_LABEL = "growth-v1";
export const GROWTH_DAYS = 30;
/** Browsers keep about 4 KiB a cookie; a value past it is not set at all. */
export const GROWTH_MAX = 4096;

export interface GrowthValue {
  v: 1;
  invite?: { code: string; at: number };
  ref?: { code: string; at: number };
  utm?: Utm;
}

export interface GrowthUpdate {
  invite?: string;
  ref?: string;
  utm?: Utm | null;
}

/** The value, checked again, or null. */
export function openGrowth(secret: string, raw: unknown, now = Date.now()): GrowthValue | null {
  const v = unseal<GrowthValue>(secret, GROWTH_LABEL, raw, now);
  if (!v || v.v !== 1) return null;
  const out: GrowthValue = { v: 1 };
  if (v.invite && typeof v.invite.code === "string" && INVITE_CODE.test(v.invite.code) && typeof v.invite.at === "number") out.invite = { code: v.invite.code, at: v.invite.at };
  if (v.ref && typeof v.ref.code === "string" && REFERRAL_CODE.test(v.ref.code) && typeof v.ref.at === "number") out.ref = { code: v.ref.code, at: v.ref.at };
  const utm = cleanUtm(v.utm);
  if (utm) out.utm = utm;
  return out;
}

/**
 * A new invite replaces the old one, a new referral the old one, and utm
 * changes only when the request carries one.
 */
export function mergeGrowth(prev: GrowthValue | null, update: GrowthUpdate, now = Date.now()): GrowthValue {
  const out: GrowthValue = { ...(prev ?? { v: 1 }), v: 1 };
  if (update.invite && INVITE_CODE.test(update.invite)) out.invite = { code: update.invite, at: now };
  if (update.ref && REFERRAL_CODE.test(update.ref)) out.ref = { code: update.ref, at: now };
  if (update.utm) out.utm = update.utm;
  return out;
}

/** The sealed value, or null when it would pass the cookie size a browser keeps. */
export function sealGrowth(secret: string, value: GrowthValue, now = Date.now()): string | null {
  const sealed = seal(secret, GROWTH_LABEL, value, now + GROWTH_DAYS * 86_400_000);
  return sealed.length <= GROWTH_MAX ? sealed : null;
}
