"use client";

import { IconInput } from "@/site/account/auth-fields";
import { FormField } from "@/site/ui/form-field";
import { LockIcon } from "@/site/ui/icons/interface-icons";

/**
 * The code box every email step shares: six digits, read by the phone's
 * number pad and filled from the email by the browser where it can.
 */
export function CodeField({ error, label = "Code from the email" }: { error?: string; label?: string }) {
  return (
    <FormField id="code" label={label} hint="6 digits" error={error}>
      <IconInput
        icon={LockIcon}
        invalid={Boolean(error)}
        id="code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9 ]*"
        maxLength={9}
        required
        autoFocus
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "code-error" : undefined}
      />
    </FormField>
  );
}

/** The two quiet buttons under a code step: a new code, and back to the start. They submit the same form with their own intent and skip its checks. */
export function CodeStepLinks({ pending, backLabel = "Start again" }: { pending: boolean; backLabel?: string }) {
  const link = "text-[14px] font-medium text-neutral-500 underline decoration-neutral-300 underline-offset-[3px] hover:text-neutral-950 disabled:opacity-60 dark:text-white/65 dark:decoration-white/30 dark:hover:text-white";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <button type="submit" name="intent" value="resend" formNoValidate disabled={pending} className={link}>
        Send a new code
      </button>
      <button type="submit" name="intent" value="restart" formNoValidate disabled={pending} className={link}>
        {backLabel}
      </button>
    </div>
  );
}
