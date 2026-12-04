"use client";

import { useActionState } from "react";

import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/identity";
import { resetState, type ResetField } from "@/lib/auth/reset-state";
import { IconInput } from "@/site/account/auth-fields";
import { authCardClass, FormStatus } from "@/site/account/auth-shell";
import { CodeInput } from "@/site/account/code-input";
import { buttonClass } from "@/site/ui/button";
import { FormField } from "@/site/ui/form-field";
import { LockIcon, UserIcon } from "@/site/ui/icons/interface-icons";

import { resetPassword } from "./actions";

/** The reset card: a username or email, then the code and the new password typed twice. */
export function ResetForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(resetPassword, resetState(next));
  const field = (id: ResetField) => ({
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
        {state.notice ? <p className="text-[15px] leading-relaxed text-neutral-600 dark:text-white/70">{state.notice}</p> : null}
        <CodeInput error={state.errors.code} pending={pending} autoSubmit={false} nextField="password" />
        <FormField id="password" label="New password" hint={`at least ${PASSWORD_MIN} characters`} error={state.errors.password}>
          <IconInput icon={LockIcon} {...field("password")} type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} />
        </FormField>
        <FormField id="confirm" label="New password again" error={state.errors.confirm}>
          <IconInput icon={LockIcon} {...field("confirm")} type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} />
        </FormField>
        <button type="submit" name="intent" value="code" disabled={pending} className={buttonClass("primary", "w-full disabled:opacity-60")}>
          {pending ? "Setting your password" : "Set the new password"}
        </button>
        <div>
          <button type="submit" name="intent" value="restart" formNoValidate disabled={pending} className="text-[14px] font-medium text-neutral-500 underline decoration-neutral-300 underline-offset-[3px] hover:text-neutral-950 dark:text-white/65 dark:decoration-white/30 dark:hover:text-white">
            Start again
          </button>
        </div>
        <FormStatus error={state.error} />
      </form>
    );
  }

  return (
    <form action={action} noValidate className={`space-y-6 ${authCardClass}`}>
      <input type="hidden" name="next" value={state.next} />
      <input type="hidden" name="intent" value="ask" />
      <FormField id="identifier" label="Username or email" error={state.errors.identifier}>
        <IconInput icon={UserIcon} {...field("identifier")} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} required defaultValue={state.identifier} />
      </FormField>
      <button type="submit" disabled={pending} className={buttonClass("primary", "w-full disabled:opacity-60")}>
        {pending ? "Sending" : "Send a code"}
      </button>
      <FormStatus error={state.error} notice={state.notice} />
    </form>
  );
}
