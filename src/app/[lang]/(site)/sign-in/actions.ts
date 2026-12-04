"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { safeNext } from "@/lib/auth/next-path";
import { rememberConnectIntent } from "@/lib/connect/intent-cookie";
import type { SignInState } from "@/lib/auth/sign-in-state";
import { finishAddEmail, finishSignIn, passwordSignIn, resendSignInCode, restartSignIn, startAddEmail } from "@/lib/auth/sign-in-steps";
import { supabaseConfigured } from "@/lib/supabase";
import { accountsConfigured } from "@/lib/supabase/server";

/**
 * The sign in form's actions (docs/accounts.md 3.3): a username or email
 * and the password, then on a new device the code sent to the email, or for
 * an older account an email to add and its code. The rules live in
 * src/lib/auth/sign-in-steps.ts.
 */
export async function signIn(prev: SignInState, form: FormData): Promise<SignInState> {
  const next = safeNext(String(form.get("next") ?? prev.next ?? ""));
  const state: SignInState = { ...prev, next, error: null, notice: null, field: null };
  if (!accountsConfigured() || !supabaseConfigured()) {
    console.error("[accounts] SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY must be set for sign in");
    // Give back what was typed, since the form resets after every action.
    const username = form.get("username");
    return { ...state, username: typeof username === "string" ? username.slice(0, 254) : state.username, error: "Signing in is not available right now. Try again later." };
  }
  const head = await headers();
  const intent = String(form.get("intent") ?? "password");
  let answer: SignInState | null;
  if (intent === "resend") return resendSignInCode(state, head);
  if (intent === "restart") return restartSignIn(state);
  if (intent === "add_email") return startAddEmail(state, form, head);
  if (intent === "code") answer = await finishSignIn(state, form, head);
  else if (intent === "add_email_code") answer = await finishAddEmail(state, form, head);
  else answer = await passwordSignIn(state, form.get("username"), form.get("password"), head);
  if (answer) return answer;
  // Signed in on the way to /connect: that page may now connect this request without a press.
  await rememberConnectIntent(next);
  redirect(next);
}
