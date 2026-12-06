"use client";

import { approveAccess, declineAccess } from "@/app/(app)/admin/access/actions";
import { createInvite, revokeInvite, setInviteLock } from "@/app/(app)/admin/custom/actions";
import { restoreReferral, voidReferral } from "@/app/(app)/admin/growth/actions";
import { setSpendCeiling } from "@/app/(app)/admin/limits/actions";
import { blockAddress, liftDevice, unblockAddress } from "@/app/(app)/admin/security/actions";
import { deleteAccount, resetEverything, resetMemory, revokeAllDevices, setDeveloper, setPlan, setStatus } from "@/app/(app)/admin/users/actions";
import type { AdminResult } from "@/lib/admin/action";

import type { Actions } from "../terminal/run";

/**
 * How the terminal and the quick security panel reach the server: the
 * admin data routes for reads, and the panel's own server actions for
 * changes, each of which checks the admin session, counts against the admin
 * write limits and logs as it does on its own page.
 */

const OFFLINE = "That did not reach the server. Try again.";

function safe<A extends unknown[], R extends AdminResult>(fn: (...a: A) => Promise<R>) {
  return (...a: A): Promise<R> => fn(...a).catch(() => ({ ok: false, error: OFFLINE }) as R);
}

export const ACTIONS: Actions = {
  blockAddress: safe(blockAddress),
  unblockAddress: safe(unblockAddress),
  liftDevice: safe(liftDevice),
  setStatus: safe(setStatus),
  setPlan: safe(setPlan),
  revokeAllDevices: safe(revokeAllDevices),
  deleteAccount: safe(deleteAccount),
  resetMemory: safe(resetMemory),
  resetEverything: safe(resetEverything),
  createInvite: safe(createInvite),
  revokeInvite: safe(revokeInvite),
  voidReferral: safe(voidReferral),
  restoreReferral: safe(restoreReferral),
  setSpendCeiling: safe(setSpendCeiling),
  approveAccess: safe(approveAccess),
  declineAccess: safe(declineAccess),
  setInviteLock: safe(setInviteLock),
  setDeveloper: safe(setDeveloper),
};

/** GET an admin data route. A failure throws an Error whose message reads plainly. */
export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { cache: "no-store", credentials: "same-origin", signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new Error("Could not reach the server. Check the connection and try again.");
  }
  if (res.status === 404) throw new Error("Not found. If the session ended, reload the page to sign in again.");
  const body = (await res.json().catch(() => null)) as (T & { error?: unknown }) | null;
  if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : `The server answered ${res.status}. Try again in a minute.`);
  if (body === null) throw new Error("The server's answer could not be read.");
  return body;
}
