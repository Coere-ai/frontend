import "server-only";

import { randomBytes, randomUUID } from "node:crypto";

import { after } from "next/server";

import { sendEmail } from "@/lib/email/send";
import { alreadyRegisteredEmail, codeEmail, EMAIL_KIND_FOR } from "@/lib/email/templates";
import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { hitLimit, ipSubject, limitKey, LIMITS, refundLimit, type LimitName } from "@/lib/security/limit";
import { securityOnce } from "@/lib/security/once";
import { supabase } from "@/lib/supabase";

import { migrationMissing } from "./device";
import { CODE_MINUTES, codeHash, codeMatches, makeCode, type CodePurpose } from "./code";
import type { CheckCode, SendCode } from "./code-words";
import { authSecret } from "./secret";

/**
 * Sending an email code and checking one (docs/accounts.md 3,
 * docs/security.md 10). On top of each code's own 10 minutes and 5 tries
 * (in the database), and one new code a minute for each purpose and
 * address, the shared limiter keeps two kinds of send apart:
 *
 * - A sign in code follows a right password and goes to the account's own
 *   email: 40 an hour from one address, 5 an hour and 15 a day to the email.
 * - Every other send needs no password or goes to an address a person
 *   typed (sign up, reset, adding an email, and the emails that say an
 *   address already has an account): 10 an hour from one address (40 for
 *   adding an email, which follows a password), 3 an hour from one address
 *   to one email, and 20 a day to one email.
 *
 * So asking for resets, or signing up with someone's address, never spends
 * that person's sign in codes. 30 tries at codes in 15 minutes from one
 * address. A code is drawn from the strong random source, sent, and only
 * its keyed hash is stored; the check compares in constant time.
 */

export type { CheckCode, SendCode } from "./code-words";
export { codeRefusal, maskEmail, NOT_SET_UP, sendRefusal } from "./code-words";

export const emailSubject = (email: string): string => `email:${email}`;

type Budget = { name: LimitName; subject: string; reason: string }[];

/** The limiter buckets one send counts against (the comment at the top of this file). */
export function sendBudget(purpose: CodePurpose, email: string, decoy: boolean, address: string | null): Budget {
  const ip = ipSubject(address);
  const afterPassword = purpose === "sign_in" || purpose === "add_email";
  const byIp = { name: (afterPassword ? "email_code.ip_signed" : "email_code.ip") as LimitName, subject: ip, reason: "Email code limit for one address" };
  if (purpose === "sign_in" && !decoy) {
    return [
      byIp,
      { name: "email_code.email", subject: emailSubject(email), reason: "Sign in code limit for one email" },
      { name: "email_code.email_day", subject: emailSubject(email), reason: "Sign in code limit for one email" },
    ];
  }
  return [
    byIp,
    { name: "email_code.pair", subject: `${emailSubject(email)}|${ip}`, reason: "Email code limit for one email from one address" },
    { name: "email_code.open_day", subject: emailSubject(email), reason: "Email code limit for one email" },
  ];
}

/** Counts the send in each bucket, in order. On a refusal, the buckets already counted get their hit back. */
async function overSendLimits(budget: Budget, headers: Headers, route: string): Promise<boolean> {
  const counted: Budget = [];
  for (const b of budget) {
    if ((await hitLimit(b.name, b.subject)).allowed) {
      counted.push(b);
      continue;
    }
    await giveBack(counted);
    const ip = ipSubject(addressOf(headers));
    if (securityOnce.firstIn(`rate_limited:${b.name}:${ip}`, LIMITS[b.name].windowSeconds * 1000)) {
      await logSecurityEvent("rate_limited", { headers, route, reason: b.reason });
    }
    return true;
  }
  return false;
}

const giveBack = (budget: Budget) => Promise.all(budget.map((b) => refundLimit(b.name, b.subject)));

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

/** After the new code's email went out: ends the older codes for the same purpose and address. Never throws. */
async function supersede(id: string): Promise<void> {
  try {
    const { error } = await supabase().rpc("auth_code_supersede", { p_id: id });
    if (error) console.error("older email codes not ended", error.code);
  } catch {
    console.error("older email codes not ended");
  }
}

/** The keyed hash the code table and the limiter know an address by. */
export const emailKey = (email: string): string => limitKey(emailSubject(email));

/**
 * Whether migration 20261203100000_email_auth has run, so a step can say
 * email is not set up before it looks anything up, and its answer never
 * depends on whether an account exists.
 */
export async function emailTablesReady(): Promise<boolean> {
  const { error } = await supabase().rpc("auth_code_take", { p_id: "00000000-0000-0000-0000-000000000000", p_purpose: "reset" });
  if (!error) return true;
  if (migrationMissing(error.code)) return false;
  throw new Error(`email code table read failed (${error.code})`);
}

/**
 * Sends a code for `purpose` to `email`. With `decoy`, the address already
 * has an account and a sign up (or adding it to another account) was tried
 * with it: a code row is still made, with a hash nobody knows, and the
 * email says the account exists, so the form looks the same either way and
 * never says which addresses have one.
 *
 * With `later`, the code is stored now and the email goes after the answer
 * (Next's `after`), so how long Resend takes never shows in the answer's
 * timing. A send that then fails is only logged, and the older code stays.
 */
export async function sendCode(o: { purpose: CodePurpose; email: string; userId: string | null; headers: Headers; route: string; decoy?: boolean; later?: boolean }): Promise<SendCode> {
  const secret = authSecret();
  if (!secret) return { ok: false, reason: "not_set_up" };
  const decoy = o.decoy === true;
  const budget = sendBudget(o.purpose, o.email, decoy, addressOf(o.headers));
  if (await overSendLimits(budget, o.headers, o.route)) return { ok: false, reason: "limited" };
  const id = randomUUID();
  const code = makeCode();
  const hash = decoy ? codeHash(secret, id, randomBytes(16).toString("hex")) : codeHash(secret, id, code);
  const stored = await storeCode(o.purpose, o.email, o.userId, hash, id);
  if (!stored.ok) {
    // Nothing was sent, so this press costs no place in the hour's or the day's budget.
    await giveBack(budget);
    if (!("wait" in stored)) return { ok: false, reason: stored.error === "missing" ? "not_set_up" : "failed" };
    return { ok: false, reason: "wait", seconds: stored.wait };
  }

  const deliver = async (): Promise<boolean> => {
    const sent = await sendEmail({
      kind: decoy ? "already_registered" : EMAIL_KIND_FOR[o.purpose],
      to: o.email,
      userId: o.userId,
      message: decoy ? alreadyRegisteredEmail(o.purpose === "add_email" ? "add_email" : "sign_up") : codeEmail(o.purpose, code),
      idempotencyKey: id,
    });
    if (!sent.ok) {
      // The code row stays, unsent, so the one a minute rule still paces the next try; the older code keeps working.
      await giveBack(budget);
      return false;
    }
    await supersede(id);
    await logSecurityEvent("code_sent", { userId: o.userId, headers: o.headers, route: o.route, reason: o.purpose.replace("_", " ") });
    return true;
  };

  if (o.later) {
    after(async () => {
      if (!(await deliver().catch(() => false))) console.error("email code not sent", o.purpose);
    });
    return { ok: true, codeId: id };
  }
  if (!(await deliver())) return { ok: false, reason: "failed" };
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

