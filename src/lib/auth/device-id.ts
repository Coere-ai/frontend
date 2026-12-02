import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { subKey } from "./secret";

/**
 * The device cookie's value: a random id and its signature, `<id>.<sig>`.
 * The id names this browser for one account per device and for trusted
 * devices; the signature means a made up id is refused, so nobody can pick
 * another device's id or a fresh one per try without a server round trip.
 * The id alone grants nothing, so the operator may see it on the Security
 * page and lift it.
 */

const ID = /^[A-Za-z0-9_-]{22}$/;
const SIG = /^[A-Za-z0-9_-]{43}$/;

function sign(secret: string, id: string): string {
  return createHmac("sha256", subKey(secret, "device")).update(id).digest("base64url");
}

/** A new device: 16 random bytes as the id. */
export function mintDevice(secret: string): { id: string; cookie: string } {
  const id = randomBytes(16).toString("base64url");
  return { id, cookie: `${id}.${sign(secret, id)}` };
}

/** The id of a cookie this server signed, or null. */
export function readDevice(secret: string, cookie: unknown): string | null {
  if (typeof cookie !== "string") return null;
  const [id, sig, extra] = cookie.split(".");
  if (extra !== undefined || !id || !sig || !ID.test(id) || !SIG.test(sig)) return null;
  const want = Buffer.from(sign(secret, id));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}
