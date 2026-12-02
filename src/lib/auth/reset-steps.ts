import "server-only";

import { randomUUID } from "node:crypto";

import { newPasswordProblem } from "@/lib/account/password-change";
import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { hitLimit, ipSubject, LIMITS } from "@/lib/security/limit";
import { securityOnce } from "@/lib/security/once";
import { supabase, supabaseConfigured } from "@/lib/supabase";

import { checkCode, codeRefusal, emailTablesReady, sendCode } from "./challenge";
import { CODE_MINUTES } from "./code";
import { ensureDevice, forgetDevices, trustDevice } from "./device";
import { isPlaceholderEmail, normalizeEmail, normalizeUsername } from "./identity";
import { accountByEmail, accountByUsername, type AccountRef } from "./lookup";
import { emailStepsReady, signInBrowser } from "./password-check";
import { clearPending, readPending, writePending, type Pending } from "./pending";
import type { ResetField, ResetState } from "./reset-state";

/**
 * Setting a new password by email code (docs/accounts.md 3.5). The first
 * step takes a username or an email and always answers the same way, after
 * about the same wait, whether or not an account has it, so the form never
 * says which accounts exist: the same words, the same step cookie, and the
 * email sent after the answer, so neither a failed send nor Resend's speed
 * shows. Only an account with a real email gets a code;
 * an older account still on its placeholder writes to the contact address,
 * as before.
 *
 * A right code sets the new password, forgets every device the account
 * trusts, and signs this browser in. Supabase ends the account's other web
 * sessions when its password changes.
 */

const ROUTE = "/reset-password";
const FLOOR_MS = 2500;
const UNAVAILABLE = "That did not work. Try again in a minute.";
const TIMED_OUT = "That reset timed out. Start again.";
const NO_EMAIL = "Email is not set up on this site yet. Write to us and we will set a new password for you.";
export const RESET_SENT = `If an account has that username or email, we sent a code to its email. It works for ${CODE_MINUTES} minutes.`;

const sleepUntil = (startedAt: number) => new Promise((r) => setTimeout(r, Math.max(0, FLOOR_MS - (Date.now() - startedAt))));

async function findAccount(typed: string): Promise<AccountRef | null> {
  const plain = typed.trim().toLowerCase();
  if (plain.includes("@")) {
    const email = normalizeEmail(plain);
    return email && !isPlaceholderEmail(email) ? accountByEmail(email) : null;
  }
  const username = normalizeUsername(plain);
  return username ? accountByUsername(username) : null;
}

export async function startReset(prev: ResetState, form: FormData, headers: Headers): Promise<ResetState> {
  const startedAt = Date.now();
  const identifier = String(form.get("identifier") ?? "").trim().slice(0, 254);
  const base: ResetState = { ...prev, step: "ask", identifier, errors: {}, error: null, notice: null };
  if (!identifier) return { ...base, errors: { identifier: "Enter your username or email." } };
  if (!supabaseConfigured() || !emailStepsReady()) return { ...base, error: NO_EMAIL };

  const address = addressOf(headers);
  if (!(await hitLimit("reset.ip", ipSubject(address))).allowed) {
    if (securityOnce.firstIn(`rate_limited:reset:${ipSubject(address)}`, LIMITS["reset.ip"].windowSeconds * 1000)) {
      await logSecurityEvent("rate_limited", { headers, route: ROUTE, reason: "Password reset limit for one address" });
    }
    return { ...base, error: "Too many tries. Wait an hour and try again." };
  }

  // Every answer from here on is the same, after the same floor, and sets the
  // same cookie, whether or not an account has the name: only what is inside
  // the sealed step differs.
  let pending: Extract<Pending, { step: "reset" }> = { step: "reset", codeId: randomUUID(), userId: null, next: prev.next };
  try {
    // Before the email migration runs no code can be stored for anyone, so say so before looking anything up.
    if (!(await emailTablesReady())) {
      await sleepUntil(startedAt);
      return { ...base, error: NO_EMAIL };
    }
    const account = await findAccount(identifier);
    if (account && !isPlaceholderEmail(account.email)) {
      // The email goes after the answer, so how long Resend takes never shows.
      const sent = await sendCode({ purpose: "reset", email: account.email, userId: account.id, headers, route: ROUTE, later: true }).catch(() => null);
      if (sent?.ok) {
        pending = { ...pending, codeId: sent.codeId, userId: account.id };
      } else if (sent?.reason === "wait") {
        // A code went out a moment ago. Keep the step that holds it, so a second press does not lose it.
        const held = await readPending();
        if (held?.step === "reset" && held.userId === account.id) pending = { ...held, next: prev.next };
      } else {
        // Over a limit, or the code could not be stored: logged on the server, and the answer stays the same.
        console.error("reset code not sent", sent ? sent.reason : "threw");
      }
    }
  } catch (error) {
    console.error("reset lookup failed", error instanceof Error ? error.message : "");
    await sleepUntil(startedAt);
    return { ...base, error: UNAVAILABLE };
  }
  // No account, an older one, or one over its limit: a step that holds a code id nobody has, so the next step answers like a wrong code.
  await writePending(pending);
  await sleepUntil(startedAt);
  return { ...base, step: "code", notice: RESET_SENT };
}

/** The code and the new password. Null when the password is set and the browser signed in. */
export async function finishReset(prev: ResetState, form: FormData, headers: Headers): Promise<ResetState | null> {
  const base: ResetState = { ...prev, step: "code", errors: {}, error: null, notice: null };
  const pending = await readPending();
  if (pending?.step !== "reset") return { ...base, step: "ask", error: TIMED_OUT };
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  const problem = newPasswordProblem(password, confirm);
  if (problem) {
    const field: ResetField = problem.includes("same") ? "confirm" : "password";
    return { ...base, errors: { [field]: problem } };
  }
  try {
    const checked = await checkCode({ codeId: pending.codeId, purpose: "reset", typed: form.get("code"), userId: pending.userId, headers, route: ROUTE });
    if (!checked.ok || !pending.userId) return { ...base, errors: { code: codeRefusal(checked.ok ? "wrong" : checked.reason) } };
    const userId = pending.userId;
    const { data, error } = await supabase().auth.admin.updateUserById(userId, { password });
    if (error?.code === "weak_password") return { ...base, errors: { password: "Pick a stronger password." } };
    if (error || !data.user?.email) {
      console.error("password not reset", error?.code ?? error?.status ?? "");
      return { ...base, error: UNAVAILABLE };
    }
    await forgetDevices(userId);
    await logSecurityEvent("password_reset", { userId, headers, route: ROUTE });
    await clearPending();
    if (!(await signInBrowser(data.user.email, password))) return { ...base, step: "ask", notice: "Your new password is set. Sign in with it now." };
    // The code just proved the inbox, so this device is trusted again.
    const deviceId = await ensureDevice();
    if (deviceId) await trustDevice(userId, deviceId);
    await logSecurityEvent("sign_in", { userId, headers, route: ROUTE });
    return null;
  } catch {
    return { ...base, error: UNAVAILABLE };
  }
}

export async function restartReset(prev: ResetState): Promise<ResetState> {
  await clearPending();
  return { ...prev, step: "ask", errors: {}, error: null, notice: null };
}
