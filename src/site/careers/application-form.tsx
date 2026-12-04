"use client";

import { useState } from "react";

import { sendApplication } from "@/lib/requests/actions";
import { APPLICATION_CAPS, APPLICATION_KEEP_MONTHS, type ApplicationField } from "@/lib/requests/forms";
import { RESUME_ACCEPT, RESUME_MAX_BYTES } from "@/lib/requests/resume";
import type { Role } from "@/site/content/roles";
import Link from "@/site/i18n/link";
import { FormGuards, useFormToken } from "@/site/requests/form-guards";
import { useRequestForm } from "@/site/requests/use-request-form";
import { fieldWords, PROBLEM_WORDS } from "@/site/requests/words";
import { buttonClass } from "@/site/ui/button";
import { FormField, inputClass } from "@/site/ui/form-field";
import { CheckIcon, UploadIcon } from "@/site/ui/icons/interface-icons";

const ORDER: readonly ApplicationField[] = ["name", "email", "link", "resume", "why", "consent"];
const LINK = "font-medium text-neutral-950 underline decoration-neutral-300 underline-offset-[3px] hover:decoration-neutral-950 dark:text-white dark:decoration-white/35 dark:hover:decoration-white";

/**
 * The application form for one role: name, email, a link, the resume (PDF,
 * DOC or DOCX, at most 4 MB), why Coere, and consent to keep it for 12
 * months. The server checks the file again from its bytes and stores it in
 * a private bucket under a random name (docs/security.md 13).
 */
export function ApplicationForm({ role }: { role: Role }) {
  const token = useFormToken();
  const { answer, pending, onSubmit, touch, errors, problem } = useRequestForm(sendApplication, ORDER);
  const [file, setFile] = useState<{ name: string; tooBig: boolean } | null>(null);

  if (answer.status === "sent") {
    return (
      <div role="status" className="rounded-3xl bg-neutral-50 p-10 text-center dark:bg-white/[0.045] dark:ring-1 dark:ring-white/10">
        <span className="mx-auto grid h-12 w-12 place-items-center text-neutral-950 dark:text-brand-300">
          <CheckIcon size={36} strokeWidth={2} />
        </span>
        <p className="mt-5 text-2xl font-medium tracking-[-0.02em] text-neutral-950 dark:text-white">Application received</p>
        <p className="mt-2 text-[15px] leading-relaxed text-neutral-500 dark:text-white/65">Thanks for applying to be our {role.title}. We read every application and reply by email.</p>
      </div>
    );
  }

  const err = (f: ApplicationField) => fieldWords(f, errors[f]);
  const described = (f: ApplicationField) => (errors[f] ? `${f}-error` : undefined);
  const resumeError = file?.tooBig ? fieldWords("resume", "resume_large") : err("resume");

  return (
    <form noValidate onSubmit={onSubmit} className="relative space-y-6 rounded-3xl border border-neutral-200 p-7 md:p-9 dark:border-white/10 dark:bg-white/[0.045]">
      <FormGuards token={token} />
      <input type="hidden" name="role" value={role.slug} />
      <div>
        <p className="text-[13px] text-neutral-500 dark:text-white/60">Apply for</p>
        <p className="mt-1 text-xl font-medium tracking-[-0.02em] text-neutral-950 dark:text-white">{role.title}</p>
      </div>
      <FormField id="name" label="Full name" error={err("name")}>
        <input id="name" name="name" autoComplete="name" required maxLength={APPLICATION_CAPS.name} onChange={() => touch("name")} aria-invalid={Boolean(errors.name)} aria-describedby={described("name")} className={`${inputClass(Boolean(errors.name))} h-12`} />
      </FormField>
      <FormField id="email" label="Email" error={err("email")}>
        <input id="email" name="email" type="email" autoComplete="email" required maxLength={254} onChange={() => touch("email")} aria-invalid={Boolean(errors.email)} aria-describedby={described("email")} className={`${inputClass(Boolean(errors.email))} h-12`} />
      </FormField>
      <FormField id="link" label="LinkedIn, GitHub or portfolio" hint="optional" error={err("link")}>
        <input id="link" name="link" type="url" inputMode="url" placeholder="https://" maxLength={300} onChange={() => touch("link")} aria-invalid={Boolean(errors.link)} aria-describedby={described("link")} className={`${inputClass(Boolean(errors.link))} h-12`} />
      </FormField>
      <FormField id="resume" label="Resume" hint="PDF, DOC or DOCX, up to 4 MB" error={resumeError}>
        <label htmlFor="resume" className={`${inputClass(Boolean(resumeError))} flex h-12 cursor-pointer items-center gap-3 text-neutral-500 focus-within:border-neutral-950 dark:text-white/60 dark:focus-within:border-brand-400`}>
          <UploadIcon size={18} />
          <span className={`truncate ${file ? "text-neutral-950 dark:text-white" : ""}`}>{file?.name || "Choose a file"}</span>
        </label>
        <input
          id="resume"
          name="resume"
          type="file"
          accept={RESUME_ACCEPT}
          required
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            setFile(f ? { name: f.name, tooBig: f.size > RESUME_MAX_BYTES } : null);
            touch("resume");
          }}
          aria-invalid={Boolean(resumeError)}
          aria-describedby={resumeError ? "resume-error" : undefined}
        />
      </FormField>
      <FormField id="why" label="Why Coere?" hint="optional" error={err("why")}>
        <textarea id="why" name="why" rows={4} maxLength={APPLICATION_CAPS.why} onChange={() => touch("why")} aria-invalid={Boolean(errors.why)} aria-describedby={described("why")} className={`${inputClass(Boolean(errors.why))} resize-y py-3`} />
      </FormField>
      <div>
        <label className="flex gap-3 text-[14px] leading-relaxed text-neutral-600 dark:text-white/70">
          <input id="consent" name="consent" type="checkbox" value="yes" required onChange={() => touch("consent")} aria-invalid={Boolean(errors.consent)} aria-describedby={described("consent")} className="mt-1 h-4 w-4 shrink-0 accent-neutral-950 dark:accent-brand-500" />
          <span>
            Keep my application and resume for {APPLICATION_KEEP_MONTHS} months, then delete them. See the{" "}
            <Link href="/privacy#forms" className={LINK}>
              privacy policy
            </Link>
            .
          </span>
        </label>
        {errors.consent ? (
          <p id="consent-error" className="mt-1.5 text-[13px] text-red-600 dark:text-red-400">
            {err("consent")}
          </p>
        ) : null}
      </div>
      {problem ? (
        <p role="alert" className="text-[14px] text-red-600 dark:text-red-400">
          {PROBLEM_WORDS[problem]}
        </p>
      ) : null}
      <button type="submit" disabled={pending || Boolean(file?.tooBig)} className={buttonClass("primary", "w-full disabled:opacity-60")}>
        {pending ? "Sending" : "Submit application"}
      </button>
    </form>
  );
}
