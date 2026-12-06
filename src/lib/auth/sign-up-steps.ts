import "server-only";

import { randomUUID } from "node:crypto";

import { newPasswordProblem } from "@/lib/account/password-change";
import { shareUsageAtSignUp } from "@/lib/account/usage-choice";
import { siteConfig } from "@/lib/site";
import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { securityOnce } from "@/lib/security/once";
import { supabaseConfigured } from "@/lib/supabase";
import { accountsConfigured } from "@/lib/supabase/server";
import { normalizeTypedCode } from "@/lib/growth/codes";
import { clearGrowth, readGrowth } from "@/lib/growth/cookie";
import { codeKind, installState, inviteState, noteGrowthEvent } from "@/lib/growth/growth-db";
import { INVITE_ONLY, inviteLockAnswer } from "@/lib/growth/invite-lock";
import { inviteLockOn } from "@/lib/growth/invite-lock-store";
import { applyGrowth, claimInvite, releaseInvite } from "@/lib/growth/redeem";
import { approvedAccess } from "@/lib/growth/approved-access";
import { resolveInstall, signUpPass, type SignUpPass } from "@/lib/growth/sign-up-gate";
import type { Utm } from "@/lib/growth/utm";

import { checkCode, codeRefusal, maskEmail, NOT_SET_UP, sendCode, sendRefusal } from "./challenge";
import { createAccount, removeAccount } from "./create-account";
import { claimDeviceSignUp, currentDevice, deviceAccountLimit, EmailMigrationMissing, ensureDevice, gateDeps, trustDevice } from "./device";
import { overLimit, signUpOverLimit } from "./guard";
import { normalizeEmail, normalizeUsername, ownEmailProblem, passwordProblem, usernameProblem } from "./identity";
import { accountByEmail, usernameTaken } from "./lookup";
import { emailStepsReady, signInBrowser } from "./password-check";
import { clearPending, readPending, writePending, type Pending } from "./pending";
import { checkSignUpGate, DEVICE_ACCOUNTS_DEFAULT, deviceRefusal, releaseSignUp, reserveSignUp, type Gate } from "./sign-up-gate";
import type { SignUpField, SignUpState } from "./sign-up-state";

/**
 * Making an account (docs/accounts.md 3.2): a username, an email and a
 * password, then a 6 digit code sent to the email. The account is made only
 * after the code is right. Until then the step waits in a sealed cookie
 * (pending.ts) and nothing is stored but the code's hash.
 *
 * An email that already has an account gets an email saying so instead of
 * a code, and the form goes on to the code step all the same, so the form
 * never says which addresses have accounts. A username is different: it
 * has to be free, so a taken one is said plainly, as before.
 *
 * Each answer is the next form state; null means the account is made and
 * signed in, and the action redirects to `next`.
 */

const ROUTE = "/sign-up";
const UNAVAILABLE = "We could not make the account. Try again in a minute.";
const NO_EMAIL = "Email is not set up on this site yet, so new accounts cannot be made. Try again later.";
const TIMED_OUT = "That sign up timed out. Fill in the form again.";
export const CODE_REFUSED = "That code does not work. Check it and try again.";

/**
 * The invite and referral a sign up brings: the growth cookie's, with a code
 * typed by hand in place of the cookie's of the same kind. A typed code must
 * name a live invite or an account's referral code, checked at most 20
 * times an hour from one address.
 */
async function growthSnapshot(form: FormData, headers: Headers): Promise<{ ok: true; invite: string | null; ref: string | null; utm: Utm | null } | { ok: false }> {
  const cookie = await readGrowth().catch(() => null);
  let invite = cookie?.invite?.code ?? null;
  let ref = cookie?.ref?.code ?? null;
  const raw = String(form.get("growthCode") ?? "").trim();
  if (raw) {
    const typed = normalizeTypedCode(raw);
    if (!typed) return { ok: false };
    if (!(await hitLimit("growth_code.ip", ipSubject(addressOf(headers)))).allowed) return { ok: false };
    const kind = await codeKind(typed.code);
    if (typed.kind === "invite" && kind === "invite_live") invite = typed.code;
    else if (typed.kind === "referral" && kind === "referral") ref = typed.code;
    else return { ok: false };
  }
  return { ok: true, invite, ref, utm: cookie?.utm ?? null };
}

function gateRefusal(gate: Exclude<Gate, { ok: true }>, deviceId: string | null, limit: number): string {
  if (gate.reason === "device") {
    return `${deviceRefusal(limit)}, and this browser has made that many. Sign in to one of them instead. If you need another account, write to ${siteConfig.email} and give this reference: ${deviceId}.`;
  }
  if (gate.reason === "address_day") return "Too many accounts were made from this network today. Try again tomorrow.";
  return "Your browser did not keep the cookie sign up needs. Allow cookies for coere.ai and try again.";
}

async function refuseGate(gate: Exclude<Gate, { ok: true }>, deviceId: string | null, headers: Headers): Promise<string> {
  const limit = gate.reason === "device" ? await deviceAccountLimit() : DEVICE_ACCOUNTS_DEFAULT;
  if (gate.reason !== "no_device" && securityOnce.firstIn(`sign_up_refused:${gate.reason}:${ipSubject(addressOf(headers))}`, 3600_000)) {
    // The Security page reads the id after "Device " to offer its Lift (refusedDevice).
    const reason = gate.reason === "device" ? `${deviceRefusal(limit)}. Device ${deviceId}` : "Accounts per address a day";
    await logSecurityEvent("sign_up_refused", { headers, route: ROUTE, reason });
  }
  return gateRefusal(gate, deviceId, limit);
}

export async function startSignUp(prev: SignUpState, form: FormData, headers: Headers): Promise<SignUpState> {
  const rawUsername = String(form.get("username") ?? "").trim().slice(0, 64);
  const rawEmail = String(form.get("email") ?? "").trim().slice(0, 254);
  const rawGrowthCode = String(form.get("growthCode") ?? "").trim().slice(0, 80);
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  const base: SignUpState = { ...prev, step: "form", username: rawUsername, email: rawEmail, growthCode: rawGrowthCode, sentTo: null, errors: {}, error: null, notice: null };

  const errors: Partial<Record<SignUpField, string>> = {};
  const usernameIssue = rawUsername ? usernameProblem(rawUsername) : "Pick a username.";
  if (usernameIssue) errors.username = usernameIssue;
  const emailIssue = ownEmailProblem(rawEmail);
  if (emailIssue) errors.email = emailIssue;
  const passwordIssue = passwordProblem(password);
  if (passwordIssue) errors.password = passwordIssue;
  else {
    const confirmIssue = newPasswordProblem(password, confirm);
    if (confirmIssue) errors.confirm = confirmIssue;
  }
  const username = normalizeUsername(rawUsername);
  const email = normalizeEmail(rawEmail);
  if (Object.keys(errors).length > 0 || !username || !email) return { ...base, errors };

  if (!accountsConfigured() || !supabaseConfigured()) {
    console.error("[accounts] SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY must be set for sign up");
    return { ...base, error: "Making an account is not available right now. Try again later." };
  }
  if (!emailStepsReady()) return { ...base, error: NO_EMAIL };

  // Invite only first, then the sign up rule, so the refusal names the
  // right step. Checked here, not only on the page: a post made without
  // the page meets the same rule.
  let early: Extract<Awaited<ReturnType<typeof growthSnapshot>>, { ok: true }> | null = null;
  if (await inviteLockOn()) {
    const snap = await growthSnapshot(form, headers).catch((): { ok: false } => ({ ok: false }));
    if (!snap.ok) return { ...base, errors: { growthCode: CODE_REFUSED } };
    const lock = inviteLockAnswer({ locked: true, invite: await inviteState(snap.invite), referral: snap.ref });
    if (!lock.ok) return { ...base, error: INVITE_ONLY };
    early = snap;
  }

  // The install gate again: the page's answer is never trusted.
  const install = await resolveInstall({ query: String(form.get("installId") ?? ""), next: prev.next, now: Date.now(), state: installState });

  if ((await overLimit(headers, username)) || (await signUpOverLimit(headers))) return { ...base, error: "Too many tries. Wait a few minutes and try again." };

  try {
    const growth = early ?? (await growthSnapshot(form, headers));
    if (!growth.ok) return { ...base, errors: { growthCode: CODE_REFUSED } };
    // The sign up rule (docs/accounts.md 3.1.4): an installed Coere, a live
    // invite or an admin's grant. Without one this is a request for access,
    // and no code goes out.
    let pass: SignUpPass | null = install.ok ? "install" : null;
    let invite = growth.invite;
    if (!pass) {
      const state = await inviteState(growth.invite);
      const approved = state === "live" ? null : await approvedAccess(email);
      pass = signUpPass({ install, invite: state, approved: approved !== null });
      if (!pass) return { ...base, requestAccess: true };
      invite = growth.invite ?? approved?.invite ?? null;
    }
    const snap = { installId: install.ok ? install.id : null, pass, invite, ref: growth.ref, utm: growth.utm };
    const deviceId = await ensureDevice();
    const gate = await checkSignUpGate(gateDeps, deviceId, addressOf(headers));
    if (!gate.ok) return { ...base, error: await refuseGate(gate, deviceId, headers) };
    if (await usernameTaken(username)) return { ...base, errors: { username: "That username is taken." } };
    const decoy = (await accountByEmail(email)) !== null;
    const sent = await sendCode({ purpose: "sign_up", email, userId: null, headers, route: ROUTE, decoy });
    if (!sent.ok) {
      // A code went out a moment ago for this same sign up (the page was reloaded): open its code step again.
      if (sent.reason === "wait") {
        const held = await pendingSignUp();
        if (held && held.email === email && held.username === username) {
          await writePending({ ...held, password, next: prev.next, shareUsage: shareUsageAtSignUp(headers), ...snap });
          return { ...base, step: "code", sentTo: maskEmail(email), notice: null };
        }
      }
      return { ...base, error: sent.reason === "not_set_up" ? NO_EMAIL : sendRefusal(sent) };
    }
    await writePending({ step: "sign_up", codeId: sent.codeId, username, email, password, next: prev.next, shareUsage: shareUsageAtSignUp(headers), ...snap });
    await noteGrowthEvent("signup_started");
    return { ...base, step: "code", sentTo: maskEmail(email), notice: null };
  } catch (error) {
    if (error instanceof EmailMigrationMissing) return { ...base, error: NO_EMAIL };
    console.error("sign up not started", error instanceof Error ? error.message : "");
    return { ...base, error: UNAVAILABLE };
  }
}

/** Whether what let a sign up go on still holds. */
async function passHolds(pass: SignUpPass | null, pending: Extract<Pending, { step: "sign_up" }>): Promise<boolean> {
  if (pass === "install") return true;
  if (pass === "invite") return (await inviteState(pending.invite ?? null)) === "live";
  if (pass === "approved") return (await approvedAccess(pending.email)) !== null;
  return false;
}

async function pendingSignUp(): Promise<Extract<Pending, { step: "sign_up" }> | null> {
  const p = await readPending();
  return p?.step === "sign_up" ? p : null;
}

const timedOut = (prev: SignUpState): SignUpState => ({ ...prev, step: "form", sentTo: null, errors: {}, error: TIMED_OUT, notice: null });

/** The code step. Null when the account is made and signed in. */
export async function finishSignUp(prev: SignUpState, form: FormData, headers: Headers): Promise<SignUpState | null> {
  const pending = await pendingSignUp();
  if (!pending) return timedOut(prev);
  const base: SignUpState = { ...prev, step: "code", username: pending.username, email: pending.email, sentTo: maskEmail(pending.email), errors: {}, error: null, notice: null };
  if (!emailStepsReady()) return { ...base, error: NO_EMAIL };

  try {
    const checked = await checkCode({ codeId: pending.codeId, purpose: "sign_up", typed: form.get("code"), userId: null, headers, route: ROUTE });
    if (!checked.ok) return { ...base, errors: { code: codeRefusal(checked.reason) } };

    // Invite only again, right before the account is made: the switch may
    // have been turned on, or the invite used up, since the code was sent.
    const locked = await inviteLockOn();
    if (locked) {
      const lock = inviteLockAnswer({ locked: true, invite: await inviteState(pending.invite ?? null), referral: pending.ref ?? null });
      if (!lock.ok) {
        await clearPending();
        return { ...base, step: "form", sentTo: null, error: INVITE_ONLY };
      }
    }

    // The sign up rule again, right before the account is made: an invite may
    // be used up, or an approval undone, since the code was sent. A step
    // sealed before the rule always carried an install id.
    const pass = pending.pass ?? (pending.installId ? "install" : null);
    if (!(await passHolds(pass, pending))) {
      await clearPending();
      return { ...base, step: "form", sentTo: null, requestAccess: true };
    }
    // A sign up the invite alone lets in takes the invite's use as invite only does.
    const needsInvite = locked || pass === "invite";

    // The device and the address are checked again: another sign up from them may have finished in the meantime.
    const deviceId = await currentDevice();
    const gate = await checkSignUpGate(gateDeps, deviceId, addressOf(headers));
    if (!gate.ok) {
      await clearPending();
      return { ...base, step: "form", sentTo: null, error: await refuseGate(gate, deviceId, headers) };
    }
    // The address's place for today is taken in one step before the account
    // is made, so sign ups finishing at the same moment cannot all pass a
    // count read before any of them was made.
    if (!(await reserveSignUp(gateDeps, addressOf(headers)))) {
      await clearPending();
      return { ...base, step: "form", sentTo: null, error: await refuseGate({ ok: false, reason: "address_day" }, deviceId, headers) };
    }
    // While invite only is on, the invite's use is taken now, before the
    // account is made, in one conditional step in the database: of sign ups
    // sharing a one use link, exactly one gets it. The rest are refused here
    // and no account is made for them. The use goes back if the account is
    // not made, and the redeem below turns it into the redemption.
    let hold: string | null = null;
    if (needsInvite && pending.invite) {
      const key = randomUUID();
      const claim = await claimInvite(pending.invite, key);
      if (claim === "claimed") hold = key;
      else if (claim !== "missing") {
        // Before file 15 has its section I ("missing"), the redeem after the account is made decides instead.
        await releaseSignUp(gateDeps, addressOf(headers));
        await clearPending();
        if (claim !== "error" && !locked) return { ...base, step: "form", sentTo: null, requestAccess: true };
        return { ...base, step: "form", sentTo: null, error: claim === "error" ? UNAVAILABLE : INVITE_ONLY };
      }
    }
    const giveBack = async () => {
      if (hold) await releaseInvite(hold);
    };
    let made: Awaited<ReturnType<typeof createAccount>>;
    try {
      made = await createAccount(pending.username, pending.email, pending.password, { shareUsage: pending.shareUsage });
    } catch (error) {
      await releaseSignUp(gateDeps, addressOf(headers));
      await giveBack();
      throw error;
    }
    if (!made.ok) {
      await releaseSignUp(gateDeps, addressOf(headers));
      await giveBack();
      await clearPending();
      if (made.reason === "taken") return { ...base, step: "form", sentTo: null, errors: { username: "That username is taken." } };
      if (made.reason === "email_taken") return { ...base, step: "form", sentTo: null, errors: { email: "That email already has an account. Sign in instead." } };
      if (made.reason === "weak_password") return { ...base, step: "form", sentTo: null, errors: { password: "Pick a stronger password." } };
      return { ...base, error: UNAVAILABLE };
    }
    const claimed = await claimDeviceSignUp(deviceId as string, made.userId, gate.deviceLifted).catch(() => false);
    if (!claimed) {
      await removeAccount(made.userId);
      await releaseSignUp(gateDeps, addressOf(headers));
      await giveBack();
      await clearPending();
      return { ...base, step: "form", sentTo: null, error: gateRefusal({ ok: false, reason: "device" }, deviceId, await deviceAccountLimit()) };
    }
    // The install, invite and referral, before the browser is signed in.
    // With invite only off it never stops the sign up.
    const outcome = await applyGrowth(made.userId, { installId: pending.installId ?? null, invite: pending.invite ?? null, ref: pending.ref ?? null, utm: pending.utm ?? null, hold }, deviceId, headers);
    // With invite only on, an account stands only with its invite redeemed.
    // The hold makes that the normal case; this catches the rest: the
    // invite revoked or expired in the seconds since the claim, the redeem
    // failing twice, or a database without the hold functions yet, where
    // two sign ups on one use can both reach here and the second finds it
    // used up. The new account goes, as when the device claim fails.
    if (needsInvite && pending.invite && outcome?.invite !== "redeemed") {
      await removeAccount(made.userId);
      await releaseSignUp(gateDeps, addressOf(headers));
      await giveBack();
      await clearPending();
      if (outcome && !locked) return { ...base, step: "form", sentTo: null, requestAccess: true };
      return { ...base, step: "form", sentTo: null, error: outcome ? INVITE_ONLY : UNAVAILABLE };
    }
    await logSecurityEvent("sign_up", { userId: made.userId, headers, route: ROUTE });
    if (pending.invite || pending.ref) await clearGrowth().catch(() => undefined);
    await trustDevice(made.userId, deviceId as string);
    await clearPending();

    if (!(await signInBrowser(made.email, pending.password))) {
      return { ...base, step: "form", sentTo: null, error: "Your account is ready, but signing in did not work. Sign in with it now." };
    }
    await logSecurityEvent("sign_in", { userId: made.userId, headers, route: ROUTE });
    return null;
  } catch (error) {
    console.error("sign up not finished", error instanceof Error ? error.message : "");
    return { ...base, error: UNAVAILABLE };
  }
}

/** Sends a new code for the sign up waiting in the cookie, at most one a minute. */
export async function resendSignUpCode(prev: SignUpState, headers: Headers): Promise<SignUpState> {
  const pending = await pendingSignUp();
  if (!pending) return timedOut(prev);
  const base: SignUpState = { ...prev, step: "code", sentTo: maskEmail(pending.email), errors: {}, error: null, notice: null };
  try {
    const decoy = (await accountByEmail(pending.email)) !== null;
    const sent = await sendCode({ purpose: "sign_up", email: pending.email, userId: null, headers, route: ROUTE, decoy });
    if (!sent.ok) return { ...base, error: sent.reason === "not_set_up" ? NOT_SET_UP : sendRefusal(sent) };
    await writePending({ ...pending, codeId: sent.codeId });
    return { ...base, notice: `A new code is on its way to ${maskEmail(pending.email)}.` };
  } catch {
    return { ...base, error: UNAVAILABLE };
  }
}

/** Back to the form, forgetting the step in the cookie. */
export async function restartSignUp(prev: SignUpState): Promise<SignUpState> {
  await clearPending();
  return { ...prev, step: "form", sentTo: null, errors: {}, error: null, notice: null };
}
