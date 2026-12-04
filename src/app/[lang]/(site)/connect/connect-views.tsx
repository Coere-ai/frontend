import type { ReactNode } from "react";

import { authCardClass, authLedeClass, authTitleClass, FormStatus } from "@/site/account/auth-shell";
import { buttonClass } from "@/site/ui/button";
import { CheckIcon, UserIcon } from "@/site/ui/icons/interface-icons";

/**
 * What /connect draws, apart from its logic (connect-card.tsx). Every state
 * draws its own heading, since the heading changes as the page works.
 */

export function Heading({ title, lede }: { title: string; lede: string }) {
  return (
    <>
      <h1 className={authTitleClass}>{title}</h1>
      <p className={authLedeClass}>{lede}</p>
    </>
  );
}

/** Who is signed in, with a line under it and the button. While `busy` the button waits under `busyLabel`. */
export function AccountCard({
  username,
  line,
  busy,
  busyLabel,
  error,
  onConnect,
}: {
  username: string | null;
  line: string | null;
  busy: boolean;
  busyLabel: string;
  error: string | null;
  onConnect: () => void;
}) {
  return (
    <div className={`space-y-6 ${authCardClass}`}>
      <div>
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center text-brand-600 dark:text-brand-300">
            <UserIcon size={26} />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] text-neutral-500 dark:text-white/60">Signed in as</p>
            <p className="text-[17px] font-medium tracking-[-0.01em] break-all text-neutral-950 dark:text-white">{username ?? "Your account"}</p>
          </div>
        </div>
        {line ? <p className="mt-4 text-[14px] leading-relaxed text-neutral-500 dark:text-white/65">{line}</p> : null}
      </div>
      <button type="button" onClick={onConnect} disabled={busy} className={buttonClass("primary", "w-full disabled:opacity-60")}>
        {busy ? busyLabel : "Connect Coere"}
      </button>
      <FormStatus error={error} />
    </div>
  );
}

/**
 * Coere is connected. Short, and complete on its own: Coere opens its
 * setup and may close this tab as soon as it has its answer.
 */
export function Connected({ username, lede, switchAccount }: { username: string | null; lede: string; switchAccount: ReactNode }) {
  return (
    <div role="status">
      <Heading title="Coere is connected" lede={lede} />
      <div className={`mt-8 ${authCardClass}`}>
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center text-brand-600 dark:text-brand-300">
            <CheckIcon size={28} strokeWidth={2} />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] text-neutral-500 dark:text-white/60">Connected as</p>
            <p className="text-[17px] font-medium tracking-[-0.01em] break-all text-neutral-950 dark:text-white">{username ?? "Your account"}</p>
          </div>
        </div>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-1.5 text-[14px] text-neutral-500 dark:text-white/60">
        <span>Not you?</span>
        {switchAccount}
      </div>
    </div>
  );
}
