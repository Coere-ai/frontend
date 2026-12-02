import "server-only";

import { logSecurityEvent } from "@/lib/security/events";
import { hitLimit, LIMITS, userSubject } from "@/lib/security/limit";
import { securityOnce } from "@/lib/security/once";
import { supabase } from "@/lib/supabase";

import { checkCode, codeRefusal, maskEmail, sendCode, sendRefusal } from "./challenge";
import { deviceTrusted, ensureDevice, trustDevice } from "./device";
import { overLimit, signedInFrom, wrongAnswerDelay } from "./guard";
import { isPlaceholderEmail, normalizeEmail, normalizeUsername, ownEmailProblem } from "./identity";
import { accountByEmail, accountByUsername, type AccountRef } from "./lookup";
import { checkPassword, emailStepsReady, signInBrowser } from "./password-check";
import { clearPending, readPending, writePending, type Pending } from "./pending";
import { signInRoute } from "./sign-in-route";
import type { SignInState } from "./sign-in-state";

/**
 * Signing in (docs/accounts.md 3.3): a username or an email, and the
 * password. On a device this account has not signed in on in the last 30
 * days, a right password then sends a 6 digit code to the account's email,
 * and only a right code signs the browser in and trusts the device again.
 * An account made before email codes adds and confirms an email first.
 *
 * The try counts against the sign in limits first. A name nobody has and a
 * wrong password get the same words and about the same wait, so the form
 * never says which usernames or emails exist. A code is sent only after a
 * right password.
 *
 * Without email set up (no Resend key) or before the email migration runs,
 * sign in works as it did: the password alone.
 *
 * Each answer is the next form state; null means signed in, and the action
 * redirects to the state's `next`.
 */

export const TOO_MANY = "Too many tries. Wait a few minutes and try again.";
const WRONG_LOGIN = "That username, email or password is wrong.";
const UNAVAILABLE = "Signing in is not available right now. Try again in a minute.";
const TIMED_OUT = "That sign in timed out. Sign in again.";
const ROUTE = "/sign-in";

async function findAccount(typed: string): Promise<{ account: AccountRef | null; limitName: string }> {
  const plain = typed.trim().toLowerCase();
  if (plain.includes("@")) {
    const email = normalizeEmail(plain);
    // A placeholder address is never a way in: it is not the person's own.
    const account = email && !isPlaceholderEmail(email) ? await accountByEmail(email) : null;
    return { account, limitName: account?.username ?? `email:${email ?? plain}` };
  }
  const username = normalizeUsername(plain);
  const account = username ? await accountByUsername(username) : null;
  return { account, limitName: username ?? `bad:${plain}` };
}

export async function passwordSignIn(prev: SignInState, rawUsername: unknown, rawPassword: unknown, headers: Headers): Promise<SignInState | null> {
  const startedAt = Date.now();
  const typed = typeof rawUsername === "string" ? rawUsername.slice(0, 254) : "";
  const failed: SignInState = { ...prev, step: "password", username: typed, sentTo: null, error: WRONG_LOGIN, notice: null, field: null };
  const password = typeof rawPassword === "string" ? rawPassword : "";
  if (!typed.trim() || !password) {
    return { ...failed, error: "Enter your username or email, and your password.", field: typed.trim() ? "password" : "username" };
  }

  let found: Awaited<ReturnType<typeof findAccount>>;
  let deviceId: string | null;
  try {
    // The device cookie is set before the lookup, so a name nobody has and a
    // wrong password set the same cookies, and the headers never say which
    // names have accounts.
    deviceId = emailStepsReady() ? await ensureDevice() : null;
    found = await findAccount(typed);
  } catch {
    console.error("sign in lookup failed");
    return { ...failed, error: UNAVAILABLE };
  }
  // A name that has no account still counts and waits like one that does.
  if (await overLimit(headers, found.limitName)) return { ...failed, error: TOO_MANY };
  const account = found.account;
  if (!account) {
    await logSecurityEvent("sign_in_failed", { headers, route: ROUTE });
    await wrongAnswerDelay(startedAt);
    return failed;
  }

  try {
    const trust = deviceId ? await deviceTrusted(account.id, deviceId) : "missing";
    const legacy = isPlaceholderEmail(account.email);
    const route = signInRoute({ deviceId, trust, legacy });

    if (route === "password") {
      const userId = await signInBrowser(account.email, password);
      if (!userId) {
        await logSecurityEvent("sign_in_failed", { userId: account.id, headers, route: ROUTE });
        await wrongAnswerDelay(startedAt);
        return failed;
      }
      if (deviceId && trust === true) await trustDevice(userId, deviceId);
      if (account.username) await signedInFrom(headers, account.username);
      await logSecurityEvent("sign_in", { userId, headers, route: ROUTE });
      return null;
    }

    const checked = await checkPassword(account.email, password);
    if (!checked.ok) {
      if (checked.reason === "unavailable") return { ...failed, error: UNAVAILABLE };
      await logSecurityEvent("sign_in_failed", { userId: account.id, headers, route: ROUTE });
      await wrongAnswerDelay(startedAt);
      return failed;
    }
    if (account.username) await signedInFrom(headers, account.username);

    const held = await readPending();
    if (route === "add_email") {
      // A code already sent to the address being added stays usable after a reload.
      const kept = held?.step === "add_email" && held.userId === account.id ? { codeId: held.codeId, email: held.email } : { codeId: null, email: null };
      await writePending({ step: "add_email", userId: account.id, username: account.username, oldEmail: account.email, password, next: prev.next, ...kept });
      return { ...failed, step: "add_email", error: null };
    }
    const sent = await sendCode({ purpose: "sign_in", email: account.email, userId: account.id, headers, route: ROUTE });
    if (!sent.ok) {
      // A code went out a moment ago, for this same sign in: open its code step again rather than refuse.
      if (sent.reason === "wait" && held?.step === "sign_in" && held.userId === account.id && held.email === account.email) {
        await writePending({ ...held, password, next: prev.next });
        return { ...failed, step: "code", sentTo: maskEmail(account.email), error: null };
      }
      return { ...failed, error: sendRefusal(sent) };
    }
    await writePending({ step: "sign_in", codeId: sent.codeId, userId: account.id, username: account.username, email: account.email, password, next: prev.next });
    return { ...failed, step: "code", sentTo: maskEmail(account.email), error: null };
  } catch (error) {
    console.error("sign in step failed", error instanceof Error ? error.message : "");
    return { ...failed, error: UNAVAILABLE };
  }
}

type SignInPending = Extract<Pending, { step: "sign_in" }>;
type AddEmailPending = Extract<Pending, { step: "add_email" }>;

const timedOut = (prev: SignInState): SignInState => ({ ...prev, step: "password", sentTo: null, error: TIMED_OUT, notice: null, field: null });

/** Signs the browser in after a right code, and trusts the device. */
async function finish(userId: string, email: string, password: string, headers: Headers): Promise<boolean> {
  const signed = await signInBrowser(email, password);
  if (!signed || signed !== userId) return false;
  const deviceId = await ensureDevice();
  if (deviceId) {
    await trustDevice(userId, deviceId);
    await logSecurityEvent("device_trusted", { userId, headers, route: ROUTE });
  }
  await logSecurityEvent("sign_in", { userId, headers, route: ROUTE });
  await clearPending();
  return true;
}

/** The code step of a sign in on a new device. Null when signed in. */
export async function finishSignIn(prev: SignInState, form: FormData, headers: Headers): Promise<SignInState | null> {
  const p = await readPending();
  if (p?.step !== "sign_in") return timedOut(prev);
  const pending: SignInPending = p;
  const base: SignInState = { ...prev, step: "code", sentTo: maskEmail(pending.email), error: null, notice: null, field: null };
  try {
    const checked = await checkCode({ codeId: pending.codeId, purpose: "sign_in", typed: form.get("code"), userId: pending.userId, headers, route: ROUTE });
    if (!checked.ok) return { ...base, error: codeRefusal(checked.reason), field: "code" };
    if (!(await finish(pending.userId, pending.email, pending.password, headers))) {
      await clearPending();
      return { ...timedOut(prev), error: "Your password changed since. Sign in again." };
    }
    return null;
  } catch {
    return { ...base, error: UNAVAILABLE };
  }
}

/** The add an email step of an older account: sends a code to the new address. */
export async function startAddEmail(prev: SignInState, form: FormData, headers: Headers): Promise<SignInState> {
  const p = await readPending();
  if (p?.step !== "add_email") return timedOut(prev);
  const pending: AddEmailPending = p;
  const raw = String(form.get("email") ?? "").trim().slice(0, 254);
  const base: SignInState = { ...prev, step: "add_email", email: raw, sentTo: null, error: null, notice: null, field: null };
  const problem = ownEmailProblem(raw);
  const email = normalizeEmail(raw);
  if (problem || !email) return { ...base, error: problem, field: "email" };
  try {
    // Counted before the lookup, so one account cannot test addresses without end.
    if (!(await hitLimit("add_email.user", userSubject(pending.userId))).allowed) {
      if (securityOnce.firstIn(`rate_limited:add_email:${pending.userId}`, LIMITS["add_email.user"].windowSeconds * 1000)) {
        await logSecurityEvent("rate_limited", { userId: pending.userId, headers, route: ROUTE, reason: "Addresses one account tried to add" });
      }
      return { ...base, error: "Too many tries. Wait an hour and try again." };
    }
    // An address another account has gets an email saying so instead of a
    // code, and the form goes on the same way, so it never says which
    // addresses have accounts. Its code step can only answer "wrong".
    const owner = await accountByEmail(email);
    const decoy = owner !== null && owner.id !== pending.userId;
    const sent = await sendCode({ purpose: "add_email", email, userId: pending.userId, headers, route: ROUTE, decoy });
    if (!sent.ok) {
      if (sent.reason === "wait" && pending.codeId && pending.email === email) return { ...base, step: "add_email_code", sentTo: maskEmail(email) };
      return { ...base, error: sendRefusal(sent) };
    }
    await writePending({ ...pending, codeId: sent.codeId, email });
    return { ...base, step: "add_email_code", sentTo: maskEmail(email) };
  } catch {
    return { ...base, error: UNAVAILABLE };
  }
}

/** The code step of adding an email: sets the account's email, then signs in. Null when signed in. */
export async function finishAddEmail(prev: SignInState, form: FormData, headers: Headers): Promise<SignInState | null> {
  const p = await readPending();
  if (p?.step !== "add_email" || !p.codeId || !p.email) return timedOut(prev);
  const pending = p as AddEmailPending & { codeId: string; email: string };
  const base: SignInState = { ...prev, step: "add_email_code", sentTo: maskEmail(pending.email), error: null, notice: null, field: null };
  try {
    const checked = await checkCode({ codeId: pending.codeId, purpose: "add_email", typed: form.get("code"), userId: pending.userId, headers, route: ROUTE });
    if (!checked.ok) return { ...base, error: codeRefusal(checked.reason), field: "code" };
    const { error } = await supabase().auth.admin.updateUserById(pending.userId, { email: pending.email, email_confirm: true });
    if (error) {
      if (error.code === "email_exists") return { ...base, step: "add_email", error: "That email is already used by another account.", field: "email" };
      console.error("email not set", error.code ?? error.status ?? "");
      return { ...base, error: UNAVAILABLE };
    }
    await logSecurityEvent("email_set", { userId: pending.userId, headers, route: ROUTE });
    if (!(await finish(pending.userId, pending.email, pending.password, headers))) {
      await clearPending();
      return { ...timedOut(prev), error: "Your email is saved. Sign in again with it." };
    }
    return null;
  } catch {
    return { ...base, error: UNAVAILABLE };
  }
}

/** Sends a new code for the step waiting in the cookie, at most one a minute. */
export async function resendSignInCode(prev: SignInState, headers: Headers): Promise<SignInState> {
  const p = await readPending();
  if (p?.step === "sign_in") {
    const base: SignInState = { ...prev, step: "code", sentTo: maskEmail(p.email), error: null, notice: null, field: null };
    const sent = await sendCode({ purpose: "sign_in", email: p.email, userId: p.userId, headers, route: ROUTE }).catch(() => null);
    if (!sent) return { ...base, error: UNAVAILABLE };
    if (!sent.ok) return { ...base, error: sendRefusal(sent) };
    await writePending({ ...p, codeId: sent.codeId });
    return { ...base, notice: `A new code is on its way to ${maskEmail(p.email)}.` };
  }
  if (p?.step === "add_email" && p.email) {
    const base: SignInState = { ...prev, step: "add_email_code", sentTo: maskEmail(p.email), error: null, notice: null, field: null };
    const email = p.email;
    const owner = await accountByEmail(email).catch(() => undefined);
    if (owner === undefined) return { ...base, error: UNAVAILABLE };
    const decoy = owner !== null && owner.id !== p.userId;
    const sent = await sendCode({ purpose: "add_email", email, userId: p.userId, headers, route: ROUTE, decoy }).catch(() => null);
    if (!sent) return { ...base, error: UNAVAILABLE };
    if (!sent.ok) return { ...base, error: sendRefusal(sent) };
    await writePending({ ...p, codeId: sent.codeId });
    return { ...base, notice: `A new code is on its way to ${maskEmail(p.email)}.` };
  }
  return timedOut(prev);
}

/** Back to the first step, forgetting the step in the cookie. */
export async function restartSignIn(prev: SignInState): Promise<SignInState> {
  await clearPending();
  return { ...prev, step: "password", sentTo: null, error: null, notice: null, field: null };
}
