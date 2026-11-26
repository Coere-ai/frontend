"use client";

import { useActionState } from "react";

import type { FormState } from "@/app/[lang]/(site)/account/actions";
import { deleteUsageStats, setUsageSharing } from "@/app/[lang]/(site)/account/privacy-actions";
import { FormStatus } from "@/site/account/auth-shell";
import { CookieSettingsButton } from "@/site/consent/cookie-settings";

import { ConfirmButton } from "./confirm-button";
import { Part, Row, rowButtonClass } from "./rows";

const initial: FormState = { error: null, notice: null };

/**
 * Usage statistics: Share or Do not share (profiles.share_usage), Delete my
 * usage statistics, and Cookie settings for this browser. Billing counts
 * (calls, tokens and spend) are not usage statistics and stay either way.
 */
export function UsageStatistics({ on, since }: { on: boolean; since: string | null }) {
  const [share, shareAction, sharing] = useActionState(setUsageSharing, initial);
  const [wipe, wipeAction, wiping] = useActionState(deleteUsageStats, initial);
  return (
    <Part
      title="Usage statistics"
      line="Coere tells coere.ai how often you use each feature: chats saved, memory sent into chats, which AI and which hour. Numbers only, never text. They show how Coere is used. Billing counts stay either way."
    >
      <ul className="divide-y divide-neutral-100 dark:divide-white/10">
        <Row name="Share usage statistics" detail={`${on ? "Shared" : "Not shared"}${since ? ` since ${day(since)}` : ""}`}>
          <form action={shareAction}>
            <input type="hidden" name="share" value={on ? "off" : "on"} />
            <button type="submit" disabled={sharing} className={`${rowButtonClass} disabled:opacity-60`}>
              {on ? "Do not share" : "Share"}
            </button>
          </form>
        </Row>
        <Row name="Delete my usage statistics" detail="Removes the counts kept for you. Billing records stay.">
          <form action={wipeAction}>
            <ConfirmButton question="Delete your usage statistics? This cannot be undone." className={`${rowButtonClass} disabled:opacity-60`}>
              {wiping ? "Deleting" : "Delete"}
            </ConfirmButton>
          </form>
        </Row>
        <Row name="Cookies in this browser" detail="Site statistics and the booking calendar run only if you allow them.">
          <CookieSettingsButton className={`${rowButtonClass} cursor-pointer`} />
        </Row>
      </ul>
      <FormStatus error={share.error} notice={share.notice} />
      <FormStatus error={wipe.error} notice={wipe.notice} />
    </Part>
  );
}

function day(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
