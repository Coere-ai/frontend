"use client";

import { useActionState } from "react";

import { signInState, type SignInState } from "@/lib/auth/sign-in-state";
import { IconInput } from "@/site/account/auth-fields";
import { authCardClass, FormStatus } from "@/site/account/auth-shell";
import { CodeInput } from "@/site/account/code-input";
import { CodeStepLinks } from "@/site/account/code-step";
import { buttonClass } from "@/site/ui/button";
import { FormField } from "@/site/ui/form-field";
import { LockIcon, MailIcon, UserIcon } from "@/site/ui/icons/interface-icons";

import { signIn } from "./actions";

/** The error that belongs to this field, if any. */
const errorFor = (state: SignInState, field: SignInState["field"]) => (state.field === field ? (state.error ?? undefined) : undefined);

const lead = "text-[15px] leading-relaxed text-neutral-600 dark:text-white/70";
const strong = "font-medium text-neutral-950 dark:text-white";

/**
 * The sign in card. First a username or email and the password; then, on a
 * device this account has not used lately, the code sent to its email. An
 * account made before email codes adds an email here and confirms it.
 */
export function SignInForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signIn, signInState(next));
  // A field's own error shows under the field; the status line takes the rest.
  const formError = state.field ? null : state.error;
  const hidden = <input type="hidden" name="next" value={state.next} />;

  if (state.step === "code" || state.step === "add_email_code") {
    const adding = state.step === "add_email_code";
    return (
      <form action={action} noValidate className={`space-y-6 ${authCardClass}`}>
        {hidden}
        <p className={lead}>
          {adding ? "To add this email, enter" : "This is a new device for your account. Enter"} the 6 digit code we sent to <span className={strong}>{state.sentTo}</span>.
        </p>
        <CodeInput error={errorFor(state, "code")} pending={pending} />
        <button type="submit" name="intent" value={adding ? "add_email_code" : "code"} disabled={pending} className={buttonClass("primary", "w-full disabled:opacity-60")}>
          {pending ? "Checking" : "Sign in"}
        </button>
        <CodeStepLinks pending={pending} backLabel="Back to sign in" />
        <FormStatus error={formError} notice={state.notice} />
      </form>
    );
  }

  if (state.step === "add_email") {
    const emailError = errorFor(state, "email");
    return (
      <form action={action} noValidate className={`space-y-6 ${authCardClass}`}>
        {hidden}
        <p className={lead}>Your account has no email yet. Add yours to keep signing in: we send a code to it now, and to new devices later. It also lets you set a new password if you forget it.</p>
        <FormField id="email" label="Email" error={emailError}>
          <IconInput icon={MailIcon} invalid={Boolean(emailError)} id="email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} required autoFocus defaultValue={state.email} aria-invalid={Boolean(emailError)} aria-describedby={emailError ? "email-error" : undefined} />
        </FormField>
        <button type="submit" name="intent" value="add_email" disabled={pending} className={buttonClass("primary", "w-full disabled:opacity-60")}>
          {pending ? "Sending your code" : "Send the code"}
        </button>
        <div>
          <button type="submit" name="intent" value="restart" formNoValidate disabled={pending} className="text-[14px] font-medium text-neutral-500 underline decoration-neutral-300 underline-offset-[3px] hover:text-neutral-950 dark:text-white/65 dark:decoration-white/30 dark:hover:text-white">
            Back to sign in
          </button>
        </div>
        <FormStatus error={formError} notice={state.notice} />
      </form>
    );
  }

  const usernameError = errorFor(state, "username");
  const passwordError = errorFor(state, "password");
  return (
    <form action={action} noValidate className={`space-y-6 ${authCardClass}`}>
      {hidden}
      <input type="hidden" name="intent" value="password" />
      <FormField id="username" label="Username or email" error={usernameError}>
        <IconInput icon={UserIcon} invalid={Boolean(usernameError)} id="username" name="username" autoComplete="username" defaultValue={state.username} autoCapitalize="none" spellCheck={false} maxLength={254} required aria-invalid={Boolean(usernameError)} aria-describedby={usernameError ? "username-error" : undefined} />
      </FormField>
      <FormField id="password" label="Password" error={passwordError}>
        <IconInput icon={LockIcon} invalid={Boolean(passwordError)} id="password" name="password" type="password" autoComplete="current-password" required aria-invalid={Boolean(passwordError)} aria-describedby={passwordError ? "password-error" : undefined} />
      </FormField>
      <button type="submit" disabled={pending} className={buttonClass("primary", "w-full disabled:opacity-60")}>
        {pending ? "Signing in" : "Sign in"}
      </button>
      <FormStatus error={formError} notice={state.notice} />
    </form>
  );
}
