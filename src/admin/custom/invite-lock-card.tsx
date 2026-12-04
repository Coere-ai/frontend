"use client";

import { useState } from "react";

import { setInviteLock } from "@/app/(app)/admin/custom/actions";
import { ago } from "@/lib/dashboard/format";
import type { AdminInviteLock } from "@/lib/growth/invite-lock-store";

import { Button, Status, Toggle } from "../controls";
import { useAction } from "../use-action";
import { useAdminData } from "../use-admin-data";

/**
 * The invite only switch (docs/accounts.md 3.1.5), on /admin/custom and
 * /admin/launch alike. Flipping it asks first, in the card, saying what
 * changes; only Turn on or Turn off saves. Existing accounts are never
 * touched.
 */
export function InviteLockCard() {
  const { data, error, reload } = useAdminData<AdminInviteLock>("/api/admin/invite-lock");
  const action = useAction(reload);
  const [asking, setAsking] = useState<boolean | null>(null);
  const on = data?.on ?? false;
  const shown = asking ?? on;

  const state = !data
    ? (error ?? "Loading")
    : on
      ? `On${data.changedAt ? ` since ${ago(data.changedAt)}` : ""}. Sign up asks for an invite.`
      : `Off${data.changedAt ? ` since ${ago(data.changedAt)}` : ""}. Anyone with Coere installed can make an account.`;

  return (
    <section className="rounded-2xl border p-5" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }} aria-labelledby="invite-lock-title">
      <div className="flex items-start gap-3">
        <Toggle id="invite-lock" labelledBy="invite-lock-title" on={shown} disabled={!data || action.pending} onChange={(v) => setAsking(v === on ? null : v)} />
        <div className="min-w-0">
          <h3 id="invite-lock-title" className="text-[13.5px] font-medium text-[color:var(--color-ink)]">
            Invite only. New accounts need a personal invite link.
          </h3>
          <p className="mt-1 text-[12px] text-[color:var(--color-muted)]">{state}</p>
          {action.message ? <p className="mt-1 text-[12px] text-[color:var(--color-ink)]">{action.message}</p> : null}
        </div>
      </div>

      {asking !== null ? (
        <div className="mt-4 border-t pt-4" style={{ borderColor: "var(--color-rule-subtle)" }}>
          <p className="text-[12.5px] text-[color:var(--color-ink)]">
            {asking
              ? "Turn invite only on? Sign up will need a live invite, from its link or its code. A referral alone will not be enough. People who already have an account keep signing in and using Coere."
              : "Turn invite only off? Anyone with Coere installed can make an account again. Invites and referrals keep working."}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              strong
              disabled={action.pending}
              onClick={() => {
                const next = asking;
                setAsking(null);
                action.run(() => setInviteLock(next, true));
              }}
            >
              {asking ? "Turn on" : "Turn off"}
            </Button>
            <Button type="button" onClick={() => setAsking(null)} autoFocus>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      {/* Read out as it changes; the line above shows it. */}
      <div className="sr-only">
        <Status text={action.message} />
      </div>
    </section>
  );
}
