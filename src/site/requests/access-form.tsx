"use client";

import { sendAccessRequest } from "@/lib/requests/actions";
import { ACCESS_CAPS, type AccessField } from "@/lib/requests/forms";
import Link from "@/site/i18n/link";
import { buttonClass } from "@/site/ui/button";
import { FormField, inputClass } from "@/site/ui/form-field";
import { CheckIcon } from "@/site/ui/icons/interface-icons";
import { Underlined } from "@/site/ui/underlined";

import { FormGuards, useFormToken } from "./form-guards";
import { useRequestForm } from "./use-request-form";
import { fieldWords, PROBLEM_WORDS } from "./words";

const ORDER: readonly AccessField[] = ["name", "email", "company", "useCase"];

/**
 * Request access: a name, an email, and two optional lines. An admin
 * approves it on /admin/access, which sends a personal Coere Premium invite
 * by email. One request per email; a second is answered the same. The sign
 * up page shows it when Coere is not installed, with what the person typed
 * in `defaults`, and `installHref` for those who want Coere first.
 */
export function AccessForm({ signIn, defaults, installHref }: { signIn: string; defaults?: { name?: string; email?: string }; installHref?: string }) {
  const token = useFormToken();
  const { answer, pending, onSubmit, touch, errors, problem } = useRequestForm(sendAccessRequest, ORDER);

  if (answer.status === "sent") {
    return (
      <div role="status" className="rounded-3xl bg-neutral-50 p-8 dark:bg-white/[0.045] dark:ring-1 dark:ring-white/10">
        <span className="grid h-10 w-10 place-items-center text-neutral-950 dark:text-brand-300">
          <CheckIcon size={30} strokeWidth={2} />
        </span>
        <p className="mt-4 text-2xl font-medium tracking-[-0.02em] text-neutral-950 dark:text-white">Thanks for your request</p>
        <p className="mt-2 text-[15px] leading-relaxed text-neutral-500 dark:text-white/65">We will email you when it is approved. Check your inbox for a note that it arrived.</p>
      </div>
    );
  }

  const err = (f: AccessField) => fieldWords(f, errors[f]);
  const described = (f: AccessField) => (errors[f] ? `${f}-error` : undefined);

  return (
    <div>
      <form noValidate onSubmit={onSubmit} className="relative space-y-5">
        <FormGuards token={token} />
        <FormField id="name" label="Name" error={err("name")}>
          <input id="name" name="name" defaultValue={defaults?.name} autoComplete="name" required maxLength={ACCESS_CAPS.name} onChange={() => touch("name")} aria-invalid={Boolean(errors.name)} aria-describedby={described("name")} className={`${inputClass(Boolean(errors.name))} h-12`} />
        </FormField>
        <FormField id="email" label="Email" error={err("email")}>
          <input id="email" name="email" type="email" defaultValue={defaults?.email} autoComplete="email" required maxLength={254} onChange={() => touch("email")} aria-invalid={Boolean(errors.email)} aria-describedby={described("email")} className={`${inputClass(Boolean(errors.email))} h-12`} />
        </FormField>
        <FormField id="company" label="Company" hint="optional" error={err("company")}>
          <input id="company" name="company" autoComplete="organization" maxLength={ACCESS_CAPS.company} onChange={() => touch("company")} aria-invalid={Boolean(errors.company)} aria-describedby={described("company")} className={`${inputClass(Boolean(errors.company))} h-12`} />
        </FormField>
        <FormField id="useCase" label="What will you use Coere for?" hint="optional" error={err("useCase")}>
          <textarea id="useCase" name="useCase" rows={3} maxLength={ACCESS_CAPS.useCase} onChange={() => touch("useCase")} aria-invalid={Boolean(errors.useCase)} aria-describedby={described("useCase")} className={`${inputClass(Boolean(errors.useCase))} resize-y py-3`} />
        </FormField>
        {problem ? (
          <p role="alert" className="text-[14px] text-red-600 dark:text-red-400">
            {PROBLEM_WORDS[problem]}
          </p>
        ) : null}
        <button type="submit" disabled={pending} className={buttonClass("primary", "h-12 w-full px-6 text-[16px] disabled:opacity-60")}>
          {pending ? "Sending" : "Request access"}
        </button>
      </form>
      {installHref ? (
        <p className="mt-8 text-center text-[14px] text-neutral-500 dark:text-white/60">
          Want Coere first?{" "}
          <a href={installHref} className="group font-medium text-neutral-950 dark:text-white">
            <Underlined>Install Coere</Underlined>
          </a>
        </p>
      ) : null}
      <p className={`${installHref ? "mt-3" : "mt-8"} text-center text-[14px] text-neutral-500 dark:text-white/60`}>
        Already have an account?{" "}
        <Link href={signIn} className="group font-medium text-neutral-950 dark:text-white">
          <Underlined>Sign in</Underlined>
        </Link>
      </p>
    </div>
  );
}
