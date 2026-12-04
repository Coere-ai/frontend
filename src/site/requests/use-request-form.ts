"use client";

import { useState, useTransition, type FormEvent } from "react";

import type { FormAnswer } from "@/lib/requests/fields";

/**
 * Sends a request form to its server action and keeps the answer. It
 * sends on submit rather than through the form's action, so a refused try
 * keeps every field as typed, the chosen file included. A send that never
 * reached the server reads as "unavailable". After a refusal, focus goes to
 * the first field to fix.
 */
export function useRequestForm<F extends string>(action: (prev: FormAnswer<F>, form: FormData) => Promise<FormAnswer<F>>, order: readonly F[], idPrefix = "") {
  const [answer, setAnswer] = useState<FormAnswer<F>>({ status: "idle" });
  const [pending, start] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    start(async () => {
      const next = await action(answer, form).catch((): FormAnswer<F> => ({ status: "refused", errors: {}, problem: "unavailable" }));
      setAnswer(next);
      if (next.status === "refused") {
        const first = order.find((f) => next.errors[f]);
        if (first) document.getElementById(`${idPrefix}${first}`)?.focus();
      }
    });
  }

  /** Forgets a field's error once the person changes it. */
  function touch(field: F) {
    setAnswer((a) => (a.status === "refused" && a.errors[field] ? { ...a, errors: { ...a.errors, [field]: undefined } } : a));
  }

  const errors: Partial<Record<F, string>> = answer.status === "refused" ? (answer.errors as Partial<Record<F, string>>) : {};
  /** Back to an empty form, for Send another. */
  const reset = () => setAnswer({ status: "idle" });

  return { answer, pending, onSubmit, touch, reset, errors, problem: answer.status === "refused" ? answer.problem : null };
}
