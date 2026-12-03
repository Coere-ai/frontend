"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { safeNext } from "@/lib/auth/next-path";
import type { SignUpState } from "@/lib/auth/sign-up-state";
import { finishSignUp, resendSignUpCode, restartSignUp, startSignUp } from "@/lib/auth/sign-up-steps";
import { vouchInstall } from "@/lib/growth/growth-db";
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
