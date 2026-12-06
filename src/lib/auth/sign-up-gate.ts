import { deviceSubject, ipSubject } from "../security/limit-core";

/**
 * Who may make an account (docs/accounts.md 3.2), apart from the database
 * so the tests hand it a stand in:
 *
 * - Up to 3 accounts per browser (site_settings sign_up.device_accounts).
 *   A browser is the signed device cookie (device.ts); one with that many
 *   live accounts may not make another until one is deleted, unless the
 *   operator lifted it on the Security page, which also starts its count
 *   again from zero.
 * - At most 3 accounts a day from one address (an IPv6 /64 counts as one),
 *   unless the operator lifted the address.
 *
 * Both raise the cost of making many accounts; neither can make it
 * impossible. Clearing cookies and changing networks get around them.
 */

export const SIGN_UPS_PER_ADDRESS_DAY = 3;

/** Live accounts one browser may have made when sign_up.device_accounts is not set (device_sign_up_limit()). */
export const DEVICE_ACCOUNTS_DEFAULT = 3;

/** The refusal's first words, from the limit in force. */
export const deviceRefusal = (limit: number): string => `Up to ${limit} ${limit === 1 ? "account" : "accounts"} per browser`;

export interface GateDeps {
  /** Whether the device already has as many live accounts as the limit. */
  deviceTaken(deviceId: string): Promise<boolean>;
  isLifted(kind: "ip" | "device", subject: string): Promise<boolean>;
  /** How many accounts the address made in its day window. */
  peekDay(subject: string): Promise<number>;
  /** Counts one account for the address in one step, and answers whether it was still within the day's limit. */
  takeDay(subject: string): Promise<boolean>;
  /** Gives one back, for a place taken by an account that was not made. */
  giveBackDay(subject: string): Promise<void>;
}

export type Gate = { ok: true; deviceLifted: boolean } | { ok: false; reason: "device" | "address_day" | "no_device" };

export async function checkSignUpGate(d: GateDeps, deviceId: string | null, address: string | null): Promise<Gate> {
  if (!deviceId) return { ok: false, reason: "no_device" };
  let deviceLifted = false;
  if (await d.deviceTaken(deviceId)) {
    deviceLifted = await d.isLifted("device", deviceSubject(deviceId));
    if (!deviceLifted) return { ok: false, reason: "device" };
  }
  const subject = ipSubject(address);
  if ((await d.peekDay(subject)) >= SIGN_UPS_PER_ADDRESS_DAY && !(await d.isLifted("ip", subject))) return { ok: false, reason: "address_day" };
  return { ok: true, deviceLifted };
}

/**
 * Takes the address's place for one account, right before it is made. The
 * count and the check are one step in the limiter, so sign ups finishing
 * at the same moment cannot all read a count below the limit. A lifted
 * address keeps its place past the limit. False, with nothing kept, when
 * the day is spent.
 */
export async function reserveSignUp(d: GateDeps, address: string | null): Promise<boolean> {
  const subject = ipSubject(address);
  if (await d.takeDay(subject)) return true;
  if (await d.isLifted("ip", subject)) return true;
  await d.giveBackDay(subject);
  return false;
}

/** Gives the place back when the account was not made after all. */
export async function releaseSignUp(d: GateDeps, address: string | null): Promise<void> {
  await d.giveBackDay(ipSubject(address));
}
