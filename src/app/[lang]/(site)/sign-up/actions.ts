"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { safeNext } from "@/lib/auth/next-path";
import { rememberConnectIntent } from "@/lib/connect/intent-cookie";
import type { SignUpState } from "@/lib/auth/sign-up-state";
import { CODE_REFUSED, finishSignUp, resendSignUpCode, restartSignUp, startSignUp } from "@/lib/auth/sign-up-steps";
import { writeGrowth } from "@/lib/growth/cookie";
import { inviteState, vouchInstall } from "@/lib/growth/growth-db";
import { typedInvite } from "@/lib/growth/invite-lock";
import { parseVouch } from "@/lib/growth/install-ping";
import { addressOf } from "@/lib/security/address";
import { hitLimit, ipSubject } from "@/lib/security/limit";

/**
 * The sign up form's actions (docs/accounts.md 3.2): the account's details,
 * then the code sent to the email, which makes the account and signs the
 * person in. The rules live in src/lib/auth/sign-up-steps.ts.
 */
export async function signUp(previous: SignUpState, form: FormData): Promise<SignUpState> {
  // The previous state comes back from the browser, so where to go next is checked again.
  const prev: SignUpState = { ...previous, next: safeNext(String(form.get("next") ?? previous.next ?? "")) };
  const intent = String(form.get("intent") ?? "start");
  const head = await headers();
  if (intent === "resend") return resendSignUpCode(prev, head);
  if (intent === "restart") return restartSignUp(prev);
  if (intent === "code") {
    const next = await finishSignUp(prev, form, head);
    if (next) return next;
    // Made the account on the way to /connect: that page may now connect this request without a press.
    await rememberConnectIntent(prev.next);
    redirect(prev.next);
  }
  return startSignUp(prev, form, head);
}

/**
 * The sign up page passes on the install id the installed Coere named in
 * its coere.hello answer (docs/accounts.md 3.1.4). It takes the same ids an
 * update's install ping takes, under the same limit (install.ip), so a page
 * script gets nothing through it that POST /api/v1/install did not already
 * allow. True when the gate will now find the id known.
 */
export async function passOnInstall(installId: unknown, version: unknown): Promise<boolean> {
  const head = await headers();
  const hit = await hitLimit("install.ip", ipSubject(addressOf(head)));
  if (!hit.allowed) return false;
  const vouch = parseVouch(installId, version, Date.now());
  if (!vouch) return false;
  return vouchInstall(vouch.installId, vouch.version);
}

export interface InviteCodeState {
  error: string | null;
}

/**
 * The invite only page's one field (docs/accounts.md 3.1.5): an invite
 * code, or a pasted invite link, typed by someone whose browser holds no
 * invite. A live one goes into the growth cookie, as opening its link
 * would, and setting the cookie renders the page again, now with the next
 * step. Checked at most 20 times an hour from one address, the same budget
 * as a code typed on the form (growth_code.ip). It counts no open.
 */
export async function enterInvite(_prev: InviteCodeState, form: FormData): Promise<InviteCodeState> {
  const code = typedInvite(form.get("invite"));
  if (!code) return { error: CODE_REFUSED };
  const head = await headers();
  if (!(await hitLimit("growth_code.ip", ipSubject(addressOf(head)))).allowed) return { error: "Too many tries. Wait an hour and try again." };
  if ((await inviteState(code)) !== "live") return { error: CODE_REFUSED };
  if (!(await writeGrowth({ invite: code }))) return { error: "Your browser did not keep the cookie sign up needs. Allow cookies for coere.ai and try again." };
  return { error: null };
}
