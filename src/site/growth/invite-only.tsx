"use client";

import { useActionState, useState } from "react";

import { siteConfig } from "@/lib/site";
import { mailtoHref } from "@/site/contact/links";
import Link from "@/site/i18n/link";
import { buttonClass } from "@/site/ui/button";
import { FormField, inputClass } from "@/site/ui/form-field";
import { Underlined } from "@/site/ui/underlined";

type Enter = (prev: { error: string | null }, form: FormData) => Promise<{ error: string | null }>;

/**
 * The sign up page while Coere is invite only and this browser holds no
 * live invite (docs/accounts.md 3.1.5). No sign up form: one way to ask
 * for an invite (the contact pop up), and, folded away, one field for an
 * invite code or link someone already has. A live code goes into the
 * growth cookie on the server, and the page renders again with the next
 * step.
 */
export function InviteOnly({ signIn, enter }: { signIn: string; enter: Enter }) {
  const [state, action, pending] = useActionState(enter, { error: null });
  const [open, setOpen] = useState(false);
  const showField = open || Boolean(state.error);
  return (
    <div>
      {/* The way to ask for an invite. A request form, when there is one, links here in place of the email. */}
      <a href={mailtoHref(siteConfig.email, "An invite to Coere")} className={buttonClass("primary", "h-12 w-full px-6 text-[16px]")}>
        Ask for an invite
      </a>
      {showField ? (
        <form action={action} noValidate className="mt-6 border-t border-neutral-200 pt-6 dark:border-white/10">
          <FormField id="invite" label="Invite code" hint="or the whole link" error={state.error ?? undefined}>
            <div className="flex gap-2">
              <input
                id="invite"
                name="invite"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={200}
                required
                aria-invalid={Boolean(state.error)}
                aria-describedby={state.error ? "invite-error" : undefined}
                className={`${inputClass(Boolean(state.error))} h-12 min-w-0 flex-1`}
              />
              <button type="submit" disabled={pending} className={buttonClass("secondary", "mt-2 h-12 shrink-0 px-5 disabled:opacity-60")}>
                {pending ? "Checking" : "Use code"}
              </button>
            </div>
          </FormField>
        </form>
      ) : (
        <p className="mt-6 text-center text-[14px] text-neutral-500 dark:text-white/60">
          <button type="button" onClick={() => setOpen(true)} className="group font-medium text-neutral-950 dark:text-white">
            <Underlined>Have an invite code?</Underlined>
          </button>
        </p>
      )}
      <p className="mt-8 text-center text-[14px] text-neutral-500 dark:text-white/60">
        Already have an account?{" "}
        <Link href={signIn} className="group font-medium text-neutral-950 dark:text-white">
          <Underlined>Sign in</Underlined>
        </Link>
      </p>
    </div>
  );
}
