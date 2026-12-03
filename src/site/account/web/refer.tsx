"use client";

import { noteReferralCopy } from "@/app/[lang]/(site)/account/actions";
import { CopyButton } from "@/site/growth/copy-button";
import { buttonClass } from "@/site/ui/button";
import { inputClass } from "@/site/ui/form-field";

import { Part } from "./rows";

/**
 * Refer a friend (docs/accounts.md 17): the person's link to copy, how many
 * opened it, joined and qualified, the credit earned and the balance. The
 * friend's name is never shown.
 */
export function Refer({ link, invited, joined, qualified, earned, balance }: { link: string; invited: number; joined: number; qualified: number; earned: string; balance: string }) {
  const figures: [string, string][] = [
    ["Invited", String(invited)],
    ["Joined", String(joined)],
    ["Qualified", String(qualified)],
    ["Credit earned", earned],
  ];
  return (
    <Part title="Refer a friend" line="Share your link. When a friend makes an account, connects Coere and builds their first memory within 30 days, you get $5 of credit.">
      <label htmlFor="referral-link" className="sr-only">
        Your referral link
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <input id="referral-link" readOnly value={link} className={`${inputClass(false)} mt-0 h-11 min-w-0 flex-1 font-mono text-[14px]`} onFocus={(e) => e.currentTarget.select()} />
        <CopyButton text={link} label="Copy link" done="Copied" className={buttonClass("secondary", "min-w-[7.5rem]")} onCopied={() => void noteReferralCopy().catch(() => undefined)} />
      </div>
      <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-6 border-y border-neutral-200 py-6 sm:grid-cols-4 dark:border-white/10">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[13px] text-neutral-500 dark:text-white/55">{label}</dt>
            <dd className="mt-1.5 text-[24px] font-medium tracking-[-0.02em] text-neutral-950 tabular-nums dark:text-white">{value}</dd>
          </div>
        ))}
      </dl>
      {invited === 0 && joined === 0 ? <p className="mt-5 text-[15px] text-neutral-500 dark:text-white/60">No one has used your link yet.</p> : null}
      <p className="mt-5 text-[15px] text-neutral-950 dark:text-white">Credit balance: {balance}. It applies to paid plans when billing starts.</p>
      <p className="mt-2 text-[13px] text-neutral-500 dark:text-white/55">Up to 20 rewards a month. Your own accounts and browsers do not count.</p>
    </Part>
  );
}
