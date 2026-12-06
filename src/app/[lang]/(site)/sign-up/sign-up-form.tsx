"use client";

import { useActionState, useState } from "react";

import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/identity";
import { signUpState, type SignUpField } from "@/lib/auth/sign-up-state";
import { IconInput } from "@/site/account/auth-fields";
import { authCardClass, FormStatus, textButtonClass } from "@/site/account/auth-shell";
import { CodeInput } from "@/site/account/code-input";
import { CodeStepLinks } from "@/site/account/code-step";
import { buttonClass } from "@/site/ui/button";
import { FormField, inputClass } from "@/site/ui/form-field";
import { LockIcon, MailIcon, UserIcon } from "@/site/ui/icons/interface-icons";
import { AccessForm } from "@/site/requests/access-form";

import { signUp } from "./actions";

/** The quiet card above the form that says what the account will get. */
function Banner({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-4 rounded-2xl border border-neutral-200 px-5 py-4 text-[15px] leading-relaxed text-neutral-950 dark:border-white/10 dark:bg-white/[0.03] dark:text-white">{children}</p>
  );
}

/**
 * The sign up card: a username, an email and a password typed twice, then
 * the code sent to that email. The account is made when the code is right,
 * and goes straight on, signed in. It carries the install id the gate
 * passed, and takes an invite or referral code typed by hand.
 */
export function SignUpForm({ next, installId, invite, referral, signIn, storeHref }: { next: string; installId: string; invite: boolean; referral: boolean; signIn: string; storeHref: string }) {
  const [state, action, pending] = useActionState(signUp, signUpState(next));
  const [codeOpen, setCodeOpen] = useState(false);
  const showCode = codeOpen || Boolean(state.growthCode) || Boolean(state.errors.growthCode);

  const field = (id: SignUpField) => ({
    id,
    name: id,
    "aria-invalid": Boolean(state.errors[id]),
    "aria-describedby": state.errors[id] ? `${id}-error` : undefined,
    invalid: Boolean(state.errors[id]),
  });

  // The server found no installed Coere, invite or grant: no account, a request for access instead.
  if (state.requestAccess) {
    return (
      <>
        <Banner>Coere is in early access. Request access and we email you an invite.</Banner>
        <AccessForm signIn={signIn} defaults={{ email: state.email }} installHref={storeHref} />
      </>
    );
  }

  if (state.step === "code") {
    return (
      <form action={action} noValidate className={`space-y-6 ${authCardClass}`}>
        <input type="hidden" name="next" value={state.next} />
        <p className="text-[15px] leading-relaxed text-neutral-600 dark:text-white/70">
          We sent a 6 digit code to <span className="font-medium text-neutral-950 dark:text-white">{state.sentTo}</span>. It works for 10 minutes.
        </p>
        <CodeInput error={state.errors.code} pending={pending} />
        <button type="submit" name="intent" value="code" disabled={pending} className={buttonClass("primary", "w-full disabled:opacity-60")}>
          {pending ? "Checking" : "Create account"}
        </button>
        <CodeStepLinks pending={pending} backLabel="Change the details" />
        <FormStatus error={state.error} notice={state.notice} />
      </form>
    );
  }

  return (
    <>
    {invite ? <Banner>Your invite to Coere Premium is ready. It is added when you make your account.</Banner> : referral ? <Banner>A friend invited you to Coere.</Banner> : null}
    <form action={action} noValidate className={`space-y-6 ${authCardClass}`}>
      <input type="hidden" name="next" value={state.next} />
      <input type="hidden" name="intent" value="start" />
      <input type="hidden" name="installId" value={installId} />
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
      {showCode ? (
        <FormField id="growthCode" label="Invite or referral code" hint="We check it when you continue" error={state.errors.growthCode}>
          <input
            id="growthCode"
            name="growthCode"
            aria-invalid={Boolean(state.errors.growthCode)}
            aria-describedby={state.errors.growthCode ? "growthCode-error" : undefined}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            maxLength={40}
            defaultValue={state.growthCode}
            className={`${inputClass(Boolean(state.errors.growthCode))} h-12`}
          />
        </FormField>
      ) : (
        <button type="button" onClick={() => setCodeOpen(true)} className={textButtonClass}>
          Have an invite or referral code?
        </button>
      )}
      <button type="submit" disabled={pending} className={buttonClass("primary", "w-full disabled:opacity-60")}>
        {pending ? "Sending your code" : "Continue"}
      </button>
      <FormStatus error={state.error} notice={state.notice} />
    </form>
    </>
  );
}
