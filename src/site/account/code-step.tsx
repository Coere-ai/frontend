"use client";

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
