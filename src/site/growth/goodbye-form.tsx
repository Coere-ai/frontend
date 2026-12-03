"use client";

import { useActionState } from "react";

import { sendGoodbye, type GoodbyeState } from "@/app/[lang]/(site)/goodbye/actions";
import { UNINSTALL_REASONS } from "@/lib/growth/goodbye";
import { buttonClass } from "@/site/ui/button";
import { inputClass } from "@/site/ui/form-field";

export interface GoodbyeWords {
  question: string;
  reasons: Record<(typeof UNINSTALL_REASONS)[number], string>;
  noteLabel: string;
  noteHint: string;
  send: string;
  sending: string;
  pickOne: string;
  thanks: string;
}

/** Why Coere was removed: one choice and a short note, both optional to the person, then thanks. */
export function GoodbyeForm({ installId, words }: { installId: string; words: GoodbyeWords }) {
  const [state, action, pending] = useActionState<GoodbyeState, FormData>(sendGoodbye, { sent: false, error: null });
  if (state.sent) {
    return (
      <p role="status" className="mt-10 border-t border-white/10 pt-8 text-[19px] text-white">
        {words.thanks}
      </p>
    );
  }
  return (
    <form action={action} className="mt-10 border-t border-white/10 pt-8">
      <input type="hidden" name="i" value={installId} />
      <fieldset aria-describedby={state.error ? "reason-error" : undefined}>
        <legend className="text-[19px] font-medium text-white">{words.question}</legend>
        <div className="mt-5 grid gap-2 sm:grid-cols-2">
          {UNINSTALL_REASONS.map((r) => (
            <label
              key={r}
              className="flex cursor-pointer items-center gap-3 rounded-2xl border border-white/10 px-4 py-3.5 text-[15px] text-white/85 transition-colors hover:border-white/25 has-[:checked]:border-brand-400 has-[:checked]:bg-white/[0.04] has-[:checked]:text-white"
            >
              <input type="radio" name="reason" value={r} className="size-4 accent-brand-500" />
              {words.reasons[r]}
            </label>
          ))}
        </div>
        {state.error ? (
          <p id="reason-error" className="mt-3 text-[14px] text-red-400">
            {words.pickOne}
          </p>
        ) : null}
      </fieldset>
      <div className="mt-8">
        <label htmlFor="note" className="block text-[15px] font-medium text-white">
          {words.noteLabel}
        </label>
        <p className="mt-1 text-[13px] text-white/50">{words.noteHint}</p>
        <textarea id="note" name="note" maxLength={300} rows={3} className={`${inputClass(false)} resize-none py-3`} />
      </div>
      <button type="submit" disabled={pending} className={buttonClass("primary", "mt-6 disabled:opacity-60")}>
        {pending ? words.sending : words.send}
      </button>
    </form>
  );
}
