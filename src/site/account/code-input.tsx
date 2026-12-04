"use client";

import { useEffect, useLayoutEffect, useReducer, useRef, type ClipboardEvent, type KeyboardEvent } from "react";

import { CODE_LENGTH, codeInputReducer, initialCodeInput, joinedCode } from "./code-input-state";

/**
 * The email code input every code step shares: six boxes, one digit each.
 *
 * Typing moves on, Backspace clears and moves back, the arrows move, and a
 * pasted or autofilled code (with spaces or a dash or not) fills every box.
 * The first box carries `autocomplete="one-time-code"`, so phones offer the
 * code from the email or a text. One hidden input sends the joined code
 * under `name`, so the server actions read the same field as before.
 *
 * When the sixth digit lands the form sends itself once, through its first
 * submit button, so the button's intent and pending state are the ones a
 * press would give. With `autoSubmit` off (a step that still needs other
 * fields), the focus moves to `nextField` instead. A refused code clears the
 * boxes, focuses the first and shows the error, which hides again as soon
 * as the person edits.
 */
export function CodeInput({
  error,
  pending,
  label = "Code from the email",
  name = "code",
  autoSubmit = true,
  nextField,
}: {
  error?: string;
  pending: boolean;
  label?: string;
  name?: string;
  autoSubmit?: boolean;
  nextField?: string;
}) {
  const [state, dispatch] = useReducer(codeInputReducer, undefined, initialCodeInput);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const row = useRef<HTMLDivElement>(null);

  // The form's pending flag, followed as it changes: its end with an error is a refused code.
  if (pending !== state.pending) dispatch({ type: "pending", pending, refused: !pending && Boolean(error) });

  // Before the next key reaches the page, so fast typing lands in the right box.
  useLayoutEffect(() => {
    if (state.focusSeq === 0) return;
    const box = boxes.current[state.focus];
    box?.focus();
    box?.select();
  }, [state.focusSeq, state.focus]);

  useEffect(() => {
    if (state.submitSeq === 0) return;
    if (!autoSubmit) {
      if (nextField) document.getElementById(nextField)?.focus();
      return;
    }
    const form = row.current?.closest("form");
    const submitter = form?.querySelector<HTMLButtonElement>('button[type="submit"]:not([formnovalidate])');
    form?.requestSubmit(submitter ?? undefined);
  }, [state.submitSeq, autoSubmit, nextField]);

  useEffect(() => {
    if (state.refusedSeq === 0 || !row.current?.animate) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    row.current.animate(
      [{ transform: "translateX(0)" }, { transform: "translateX(-6px)" }, { transform: "translateX(5px)" }, { transform: "translateX(-3px)" }, { transform: "translateX(2px)" }, { transform: "translateX(0)" }],
      { duration: 360, easing: "ease-out" },
    );
  }, [state.refusedSeq]);

  const shownError = state.edited ? undefined : error;
  const invalid = Boolean(shownError);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>, index: number) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const move = (to: number) => {
      event.preventDefault();
      dispatch({ type: "move", index: to });
    };
    switch (event.key) {
      case "Backspace":
        event.preventDefault();
        dispatch({ type: "backspace", index });
        return;
      case "Delete":
        event.preventDefault();
        dispatch({ type: "delete", index });
        return;
      case "ArrowLeft":
        return move(index - 1);
      case "ArrowRight":
        return move(index + 1);
      case "Home":
        return move(0);
      case "End":
        return move(CODE_LENGTH - 1);
    }
    // One printable character: a digit goes in, anything else is ignored.
    if (event.key.length === 1) {
      event.preventDefault();
      if (/\d/.test(event.key)) dispatch({ type: "type", index, text: event.key });
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>, index: number) => {
    event.preventDefault();
    dispatch({ type: "paste", index, text: event.clipboardData.getData("text") });
  };

  return (
    <div role="group" aria-labelledby={`${name}-label`} aria-describedby={invalid ? `${name}-error` : undefined} aria-busy={pending || undefined}>
      <label id={`${name}-label`} htmlFor={name} className="block text-[14px] font-medium text-neutral-950 dark:text-white">
        {label}
      </label>
      <div ref={row} className={`mx-auto mt-2.5 grid max-w-[384px] grid-cols-6 gap-2 transition-opacity sm:gap-3 ${pending ? "opacity-70" : ""}`}>
        {state.digits.map((digit, index) => (
          <input
            key={index}
            ref={(el) => {
              boxes.current[index] = el;
            }}
            id={index === 0 ? name : undefined}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={index === 0 ? "one-time-code" : "off"}
            autoCorrect="off"
            spellCheck={false}
            autoFocus={index === 0}
            readOnly={pending}
            aria-label={`Digit ${index + 1} of ${CODE_LENGTH}`}
            aria-invalid={invalid || undefined}
            value={digit}
            onChange={(event) => dispatch({ type: "type", index, text: event.target.value })}
            onKeyDown={(event) => onKeyDown(event, index)}
            onPaste={(event) => onPaste(event, index)}
            onFocus={(event) => event.target.select()}
            className={boxClass(Boolean(digit), invalid)}
          />
        ))}
      </div>
      {/* Always in the page, so the error is read out politely when it appears. */}
      <div aria-live="polite">
        {shownError ? (
          <p id={`${name}-error`} className="mt-2.5 text-center text-[13px] text-red-600 dark:text-red-300">
            {shownError}
          </p>
        ) : null}
      </div>
      <input type="hidden" name={name} value={joinedCode(state.digits)} />
    </div>
  );
}

/** One box: the site's input look, large tabular digits, a clear ring while focused, a firmer edge once filled, and a soft red edge on a refused code. */
function boxClass(filled: boolean, invalid: boolean): string {
  const base =
    "h-14 w-full min-w-0 rounded-xl border text-center text-[26px] leading-none font-medium tabular-nums tracking-normal caret-brand-500 outline-none transition-[border-color,box-shadow,background-color] duration-150 read-only:cursor-default focus:ring-4 sm:h-16 sm:text-[30px] text-neutral-950 dark:text-white";
  if (invalid) return `${base} border-red-300 bg-red-50/60 focus:border-red-500 focus:ring-red-100 dark:border-red-400/50 dark:bg-red-500/[0.05] dark:focus:border-red-300 dark:focus:ring-red-500/20`;
  const rest = filled ? "border-neutral-400 bg-white dark:border-white/30 dark:bg-white/[0.08]" : "border-neutral-200 bg-white dark:border-white/15 dark:bg-white/[0.04]";
  return `${base} ${rest} focus:border-neutral-950 focus:ring-brand-100 dark:focus:border-brand-400 dark:focus:bg-white/[0.07] dark:focus:ring-brand-500/25`;
}
