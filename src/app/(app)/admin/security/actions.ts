"use server";

import { headers } from "next/headers";

import { adminAction, check, done, refused, type AdminResult } from "@/lib/admin/action";
import { blockMinutes, cleanDeviceId, cleanReason, liftHours } from "@/lib/admin/security-view";
import { isAllowedIp } from "@/lib/security/allow";
import { addressOf } from "@/lib/security/events";
import { parseIp, parseRange, rangeHas } from "@/lib/security/ip";
import { deviceSubject, ipSubject, limitKey } from "@/lib/security/limit";
import { supabase } from "@/lib/supabase";

/**
 * What the operator does on the Security console (docs/security.md 5):
 * block an address or range, unblock one, lift a device or address from
 * the sign up limits, and end a lift. Each re-checks the admin session and
 * its input, counts against the console's own write limit, and leaves its
 * own security event (the database functions write it). A block reaches
 * every server instance within about 30 seconds, when each reads the list
 * again.
 */

const LIMIT = { limit: "admin_security.ip" } as const;
const SOON = "It reaches every server within about 30 seconds.";

export async function blockAddress(form: FormData): Promise<AdminResult> {
  return adminAction(
    "blockAddress",
    async () => {
      const range = parseRange(String(form.get("target") ?? ""));
      if (!range) return refused("Type one address, such as 203.0.113.7, or a range no wider than /8 (IPv4) or /32 (IPv6).");
      const minutes = blockMinutes(form.get("for"));
      if (minutes === undefined) return refused("Pick how long the block lasts.");
      const you = parseIp(addressOf(await headers()));
      if (you && rangeHas(range, you)) return refused("That covers your own address, so it would block you from the site. Use a narrower range.");
      if (isAllowedIp(range.text.replace(/\/\d+$/, ""))) return refused("That address is on SECURITY_ALLOW_IPS, which is never blocked.");
      const { error } = await supabase().rpc("security_block", { p_target: range.text, p_reason: cleanReason(form.get("reason")), p_minutes: minutes });
      if (error?.code === "22023") return refused("That is not an address.");
      check(error, "security_block");
      return done(`Blocked ${range.text.replace(/\/(32|128)$/, "")}. ${SOON}`);
    },
    LIMIT,
  );
}

export async function unblockAddress(id: number): Promise<AdminResult> {
  return adminAction(
    "unblockAddress",
    async () => {
      if (!Number.isSafeInteger(id) || id < 1) return refused("That block is gone. Reload the page.");
      const { data, error } = await supabase().rpc("security_unblock", { p_id: id });
      check(error, "security_unblock");
      return data === true ? done(`Unblocked. ${SOON}`) : refused("That block had already ended.");
    },
    LIMIT,
  );
}

export async function liftLimit(form: FormData): Promise<AdminResult> {
  return adminAction(
    "liftLimit",
    async () => {
      const kind = form.get("kind");
      const hours = liftHours(form.get("for"));
      if (hours === undefined) return refused("Pick how long the lift lasts.");
      const reason = cleanReason(form.get("reason"));
      const raw = String(form.get("value") ?? "");
      if (kind === "ip") {
        const ip = parseIp(raw);
        if (!ip) return refused("Type one address, such as 203.0.113.7.");
        const { error } = await supabase().rpc("security_lift", { p_kind: "ip", p_key_hash: limitKey(ipSubject(ip.text)), p_label: ip.text, p_reason: reason, p_hours: hours, p_ip: ip.text });
        check(error, "security_lift");
        return done(`Lifted ${ip.text}. Its limits start again from zero, and a block of it is lifted.`);
      }
      if (kind === "device") return await lift(raw, reason, hours);
      return refused("Pick a device or an address.");
    },
    LIMIT,
  );
}

const BAD_DEVICE = "Paste the device id: 8 to 128 letters, digits, dashes or underscores.";

/**
 * Lifts a device: security_lift clears its count of accounts per browser
 * (20261216000000_device_accounts) and lets it past the limit while the
 * lift lasts.
 */
async function lift(raw: unknown, reason: string, hours: number): Promise<AdminResult> {
  const id = cleanDeviceId(raw);
  if (!id) return refused(BAD_DEVICE);
  const { error } = await supabase().rpc("security_lift", { p_kind: "device", p_key_hash: limitKey(deviceSubject(id)), p_label: `${id.slice(0, 8)}…`, p_reason: reason, p_hours: hours });
  check(error, "security_lift");
  return done("Lifted the device. Its count of accounts starts again from zero, and it may make more while the lift lasts.");
}

/** The Lift on a refused sign up's row and the terminal's unblock device: a week, for the accounts per browser refusal. */
export async function liftDevice(id: string): Promise<AdminResult> {
  return adminAction("liftDevice", () => lift(id, "Sign up refused: accounts per browser", 168), LIMIT);
}

export async function endLift(id: number): Promise<AdminResult> {
  return adminAction(
    "endLift",
    async () => {
      if (!Number.isSafeInteger(id) || id < 1) return refused("That lift is gone. Reload the page.");
      const { data, error } = await supabase().rpc("security_end_lift", { p_id: id });
      check(error, "security_end_lift");
      return data === true ? done("Lift ended.") : refused("That lift had already ended.");
    },
    LIMIT,
  );
}
