"use client";

import { useState } from "react";

import { sendContactRequest } from "@/lib/requests/actions";
import type { FieldError, FormProblem } from "@/lib/requests/fields";
import { CONTACT_CAPS, CONTACT_TOPICS, type ContactField, type ContactTopic } from "@/lib/requests/forms";
import { useMessages } from "@/site/i18n/client";
import type { Messages } from "@/site/i18n/messages/types";
import { FormGuards, useFormToken } from "@/site/requests/form-guards";
import { useRequestForm } from "@/site/requests/use-request-form";
import { buttonClass } from "@/site/ui/button";
import { FormField, inputClass } from "@/site/ui/form-field";
import { CheckIcon } from "@/site/ui/icons/interface-icons";
import { SelectMenu } from "@/site/ui/select-menu";

const ORDER: readonly ContactField[] = ["name", "email", "company", "topic", "message"];

type Words = Messages["chrome"]["contact"];

function fieldLine(c: Words, field: ContactField, code: FieldError | undefined): string | undefined {
  if (!code) return undefined;
  if (code === "long") return c.errors.long;
  if (field === "email") return c.errors.email;
  if (field === "topic") return c.errors.topic;
  if (field === "message") return c.errors.message;
  return c.errors.name;
}

const PROBLEM_KEY: Record<FormProblem, keyof Words["problems"]> = { fast: "fast", stale: "stale", too_many: "tooMany", unavailable: "unavailable" };

/**
 * The Contact form: name, email, an optional company, a topic and the
 * message. It goes to the admin panel's Inbox (docs/admin.md, Requests).
 * The same form sits in the contact pop up and on /contact; `idPrefix`
 * keeps their field ids apart. `subject`, from a link that asked for one,
 * starts the topic: a demo link starts it on Sales.
 */
export function ContactForm({ idPrefix = "contact-", subject = "", onDone }: { idPrefix?: string; subject?: string; onDone?: () => void }) {
  const c = useMessages("chrome").contact;
  const token = useFormToken();
  const [round, setRound] = useState(0);
  const form = useRequestForm(sendContactRequest, ORDER, idPrefix);
  const [topic, setTopic] = useState<ContactTopic>(/demo|sales|plan|pricing/i.test(subject) ? "sales" : /press/i.test(subject) ? "press" : "general");

  if (form.answer.status === "sent") {
    return (
      <div role="status" className="py-4">
        <span className="grid h-10 w-10 place-items-center text-brand-300">
          <CheckIcon size={30} strokeWidth={2} />
        </span>
        <p className="mt-3 text-[22px] font-medium tracking-[-0.02em] text-white">{c.sentTitle}</p>
        <p className="mt-2 text-[15px] leading-relaxed text-white/65">{c.sentLine}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" onClick={() => (setRound((r) => r + 1), form.reset())} className={buttonClass("primary", "h-11 px-5")}>
            {c.another}
          </button>
          {onDone ? (
            <button type="button" onClick={onDone} className={buttonClass("secondary", "h-11 px-5")}>
              {c.close}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  const id = (f: ContactField) => `${idPrefix}${f}`;
  const err = (f: ContactField) => fieldLine(c, f, form.answer.status === "refused" ? form.answer.errors[f] : undefined);
  const described = (f: ContactField) => (err(f) ? `${id(f)}-error` : undefined);
  const labels = CONTACT_TOPICS.map((t) => c.topics[t]);

  return (
    <form key={round} noValidate onSubmit={form.onSubmit} className="relative space-y-4">
      <FormGuards token={token} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={id("name")} label={c.name} error={err("name")}>
          <input id={id("name")} name="name" autoComplete="name" required maxLength={CONTACT_CAPS.name} onChange={() => form.touch("name")} aria-invalid={Boolean(err("name"))} aria-describedby={described("name")} className={`${inputClass(Boolean(err("name")))} h-11`} />
        </FormField>
        <FormField id={id("email")} label={c.email} error={err("email")}>
          <input id={id("email")} name="email" type="email" autoComplete="email" required maxLength={254} onChange={() => form.touch("email")} aria-invalid={Boolean(err("email"))} aria-describedby={described("email")} className={`${inputClass(Boolean(err("email")))} h-11`} />
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id={id("company")} label={c.company} hint={c.optional} error={err("company")}>
          <input id={id("company")} name="company" autoComplete="organization" maxLength={CONTACT_CAPS.company} onChange={() => form.touch("company")} aria-invalid={Boolean(err("company"))} aria-describedby={described("company")} className={`${inputClass(Boolean(err("company")))} h-11`} />
        </FormField>
        <div className="[&>div>span]:text-[14px] [&>div>span]:font-medium [&>div>span]:text-white">
          <input type="hidden" name="topic" value={topic} />
          <SelectMenu
            label={c.topic}
            value={c.topics[topic]}
            options={labels}
            onChange={(label) => {
              const picked = CONTACT_TOPICS[labels.indexOf(label)];
              if (picked) setTopic(picked);
              form.touch("topic");
            }}
          />
          {err("topic") ? <p className="mt-1.5 text-[13px] text-red-400">{err("topic")}</p> : null}
        </div>
      </div>
      <FormField id={id("message")} label={c.message} error={err("message")}>
        <textarea id={id("message")} name="message" rows={5} required maxLength={CONTACT_CAPS.message} onChange={() => form.touch("message")} aria-invalid={Boolean(err("message"))} aria-describedby={described("message")} className={`${inputClass(Boolean(err("message")))} resize-y py-3`} />
      </FormField>
      {form.problem ? (
        <p role="alert" className="text-[14px] text-red-400">
          {c.problems[PROBLEM_KEY[form.problem]]}
        </p>
      ) : null}
      <button type="submit" disabled={form.pending} className={buttonClass("primary", "h-11 w-full px-6 text-[15px] disabled:opacity-60")}>
        {form.pending ? c.sending : c.send}
      </button>
    </form>
  );
}
