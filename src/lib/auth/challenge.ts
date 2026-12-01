import "server-only";

import { randomBytes, randomUUID } from "node:crypto";

import { sendEmail } from "@/lib/email/send";
import { alreadyRegisteredEmail, codeEmail, EMAIL_KIND_FOR } from "@/lib/email/templates";
import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { hitLimit, ipSubject, limitKey, LIMITS, refundLimit } from "@/lib/security/limit";
import { securityOnce } from "@/lib/security/once";
import { supabase } from "@/lib/supabase";

import { migrationMissing } from "./device";
import { CODE_MINUTES, codeHash, codeMatches, makeCode, type CodePurpose } from "./code";
import type { CheckCode, SendCode } from "./code-words";
import { authSecret } from "./secret";

/**
 * Sending an email code and checking one (docs/accounts.md 3). Limits, on
 * top of each code's own 10 minutes and 5 tries (in the database): 10 codes
 * an hour from one address, 5 an hour and 15 a day to one email address, one new code a
 * minute for each purpose and address, and 30 tries at codes in 15 minutes
 * from one address. A code is drawn from the strong random source, sent,
 * and only its keyed hash is stored; the check compares in constant time.
 */

export type { CheckCode, SendCode } from "./code-words";
export { codeRefusal, maskEmail, NOT_SET_UP, sendRefusal } from "./code-words";

export const emailSubject = (email: string): string => `email:${email}`;

async function overSendLimits(email: string, headers: Headers, route: string): Promise<boolean> {
  const address = addressOf(headers);
  const byIp = await hitLimit("email_code.ip", ipSubject(address));
  const byEmail = byIp.allowed ? await hitLimit("email_code.email", emailSubject(email)) : null;
  const byDay = byEmail?.allowed ? await hitLimit("email_code.email_day", emailSubject(email)) : null;
  if (byIp.allowed && byEmail?.allowed && byDay?.allowed) return false;
  if (securityOnce.firstIn(`rate_limited:email_code:${ipSubject(address)}`, LIMITS["email_code.ip"].windowSeconds * 1000)) {
    await logSecurityEvent("rate_limited", { headers, route, reason: byIp.allowed ? "Email code limit for one address" : "Email code limit for one network" });
  }
  return true;
}

async function storeCode(purpose: CodePurpose, email: string, userId: string | null, hash: string, id: string): Promise<{ ok: true } | { ok: false; wait: number } | { ok: false; error: "missing" | "failed" }> {
  const { data, error } = await supabase().rpc("auth_code_start", {
    p_id: id,
    p_purpose: purpose,
    p_email_key: emailKey(email),
    p_user: userId,
    p_code_hash: hash,
    p_minutes: CODE_MINUTES,
  });
  if (error) {
    if (migrationMissing(error.code)) return { ok: false, error: "missing" };
    console.error("email code not stored", error.code);
    return { ok: false, error: "failed" };
  }
  const answer = data as { ok?: boolean; wait?: number } | null;
  if (answer?.ok === true) return { ok: true };
  return { ok: false, wait: typeof answer?.wait === "number" ? answer.wait : 60 };
}

/** The keyed hash the code table and the limiter know an address by. */
export const emailKey = (email: string): string => limitKey(emailSubject(email));

/**
 * Sends a code for `purpose` to `email`. With `decoy`, the address already
 * has an account and a sign up was tried with it: a code row is still made,
 * with a hash nobody knows, and the email says the account exists, so the
 * form looks the same either way and never says which addresses have one.
 */
export async function sendCode(o: { purpose: CodePurpose; email: string; userId: string | null; headers: Headers; route: string; decoy?: boolean }): Promise<SendCode> {
  const secret = authSecret();
  if (!secret) return { ok: false, reason: "not_set_up" };
  if (await overSendLimits(o.email, o.headers, o.route)) return { ok: false, reason: "limited" };
  const id = randomUUID();
  const code = makeCode();
  const hash = o.decoy ? codeHash(secret, id, randomBytes(16).toString("hex")) : codeHash(secret, id, code);
  const stored = await storeCode(o.purpose, o.email, o.userId, hash, id);
  if (!stored.ok) {
    if (!("wait" in stored)) return { ok: false, reason: stored.error === "missing" ? "not_set_up" : "failed" };
    // Nothing was sent, so a second press inside the minute costs no place in the hour's or the day's budget.
    await Promise.all([
      refundLimit("email_code.ip", ipSubject(addressOf(o.headers))),
      refundLimit("email_code.email", emailSubject(o.email)),
      refundLimit("email_code.email_day", emailSubject(o.email)),
    ]);
    return { ok: false, reason: "wait", seconds: stored.wait };
  }
  const sent = await sendEmail({
    kind: o.decoy ? "already_registered" : EMAIL_KIND_FOR[o.purpose],
    to: o.email,
    userId: o.userId,
    message: o.decoy ? alreadyRegisteredEmail() : codeEmail(o.purpose, code),
    idempotencyKey: id,
  });
  if (!sent.ok) return { ok: false, reason: sent.reason };
  await logSecurityEvent("code_sent", { userId: o.userId, headers: o.headers, route: o.route, reason: o.purpose.replace("_", " ") });
  return { ok: true, codeId: id };
}


const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Checks a typed code against the stored hash. The try is counted in the
 * database before the answer, then compared here in constant time, and a
 * right code is marked used so it works once.
 */
export async function checkCode(o: { codeId: string; purpose: CodePurpose; typed: unknown; userId: string | null; headers: Headers; route: string }): Promise<CheckCode> {
  const secret = authSecret();
  if (!secret) return { ok: false, reason: "failed" };
  const address = addressOf(o.headers);
  if (!(await hitLimit("code_try.ip", ipSubject(address))).allowed) {
    if (securityOnce.firstIn(`rate_limited:code_try:${ipSubject(address)}`, LIMITS["code_try.ip"].windowSeconds * 1000)) {
      await logSecurityEvent("rate_limited", { headers: o.headers, route: o.route, reason: "Email code tries for one address" });
    }
    return { ok: false, reason: "limited" };
  }
  if (!UUID.test(o.codeId)) return { ok: false, reason: "wrong" };
  const { data, error } = await supabase().rpc("auth_code_take", { p_id: o.codeId, p_purpose: o.purpose });
  if (error) {
    console.error("email code not read", error.code);
    return { ok: false, reason: "failed" };
  }
  const row = data as { state?: string; code_hash?: string } | null;
  const state = row?.state;
  // A code that is missing (a reset for no account) is checked against nothing, and answers like a wrong code.
  const right = codeMatches(secret, o.codeId, state === "ok" && typeof row?.code_hash === "string" ? row.code_hash : "", o.typed);
  if (state === "ok" && right) {
    const used = await supabase().rpc("auth_code_use", { p_id: o.codeId });
    if (!used.error && used.data === true) return { ok: true };
    return { ok: false, reason: "expired" };
  }
  if (state === "spent") return { ok: false, reason: "spent" };
  if (state === "expired" || state === "used") return { ok: false, reason: "expired" };
  if (securityOnce.firstIn(`code_failed:${ipSubject(address)}`, 60_000)) {
    await logSecurityEvent("code_failed", { userId: o.userId, headers: o.headers, route: o.route, reason: `Wrong ${o.purpose.replace("_", " ")} code` });
  }
  return { ok: false, reason: "wrong" };
}

