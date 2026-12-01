import { deviceSubject, ipSubject } from "../security/limit-core";

/**
 * Who may make an account (docs/accounts.md 3.2), apart from the database
 * so the tests hand it a stand in:
 *
 * - One account per device. A device is the signed device cookie
 *   (device.ts); a device that made an account may not make another, even
 *   after deleting it, unless the operator lifted it on the Security page.
 * - At most 3 accounts a day from one address (an IPv6 /64 counts as one),
 *   unless the operator lifted the address.
 *
 * Both raise the cost of making many accounts; neither can make it
 * impossible. Clearing cookies and changing networks get around them.
 */

export const SIGN_UPS_PER_ADDRESS_DAY = 3;

export interface GateDeps {
  deviceTaken(deviceId: string): Promise<boolean>;
  isLifted(kind: "ip" | "device", subject: string): Promise<boolean>;
  /** How many accounts the address made in its day window. */
  peekDay(subject: string): Promise<number>;
  /** Counts one account made from the address. */
  hitDay(subject: string): Promise<void>;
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

/** After an account is made: counts it against its address's day. */
export async function countSignUp(d: GateDeps, address: string | null): Promise<void> {
  await d.hitDay(ipSubject(address));
}
