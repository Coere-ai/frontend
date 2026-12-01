"use client";

import { useActionState } from "react";

import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/identity";
import { signUpState, type SignUpField } from "@/lib/auth/sign-up-state";
import { IconInput } from "@/site/account/auth-fields";
import { authCardClass, FormStatus } from "@/site/account/auth-shell";
import { CodeField, CodeStepLinks } from "@/site/account/code-step";
import { buttonClass } from "@/site/ui/button";
import { FormField } from "@/site/ui/form-field";
import { LockIcon, MailIcon, UserIcon } from "@/site/ui/icons/interface-icons";

import { signUp } from "./actions";

/**
 * The sign up card: a username, an email and a password typed twice, then
 * the code sent to that email. The account is made when the code is right,
 * and goes straight on, signed in.
 */
export function SignUpForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(signUp, signUpState(next));

  const field = (id: SignUpField) => ({
    id,
    name: id,
    "aria-invalid": Boolean(state.errors[id]),
    "aria-describedby": state.errors[id] ? `${id}-error` : undefined,
    invalid: Boolean(state.errors[id]),
  });

  if (state.step === "code") {
    return (
      <form action={action} noValidate className={`space-y-6 ${authCardClass}`}>
        <input type="hidden" name="next" value={state.next} />
        <p className="text-[15px] leading-relaxed text-neutral-600 dark:text-white/70">
          We sent a 6 digit code to <span className="font-medium text-neutral-950 dark:text-white">{state.sentTo}</span>. It works for 10 minutes.
        </p>
        <CodeField error={state.errors.code} />
        <button type="submit" name="intent" value="code" disabled={pending} className={buttonClass("primary", "w-full disabled:opacity-60")}>
          {pending ? "Checking" : "Create account"}
        </button>
        <CodeStepLinks pending={pending} backLabel="Change the details" />
        <FormStatus error={state.error} notice={state.notice} />
      </form>
    );
  }

  return (
    <form action={action} noValidate className={`space-y-6 ${authCardClass}`}>
      <input type="hidden" name="next" value={state.next} />
      <input type="hidden" name="intent" value="start" />
      <FormField id="username" label="Username" hint="3 to 24 letters, numbers or underscores" error={state.errors.username}>
        <IconInput icon={UserIcon} {...field("username")} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={24} required defaultValue={state.username} />
      </FormField>
      <FormField id="email" label="Email" hint="we send a code to it" error={state.errors.email}>
        <IconInput icon={MailIcon} {...field("email")} type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} required defaultValue={state.email} />
      </FormField>
      <FormField id="password" label="Password" hint={`at least ${PASSWORD_MIN} characters`} error={state.errors.password}>
        <IconInput icon={LockIcon} {...field("password")} type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} />
      </FormField>
      <FormField id="confirm" label="Password again" error={state.errors.confirm}>
        <IconInput icon={LockIcon} {...field("confirm")} type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} />
      </FormField>
      <button type="submit" disabled={pending} className={buttonClass("primary", "w-full disabled:opacity-60")}>
        {pending ? "Sending your code" : "Continue"}
      </button>
      <FormStatus error={state.error} notice={state.notice} />
    </form>
  );
}
