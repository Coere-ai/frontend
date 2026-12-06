"use client";

import { resetFirstBuild } from "@/app/(app)/admin/users/actions";
import { limitsInForce } from "@/lib/admin/limits-in-force";
import type { UserDetailPayload } from "@/lib/admin/types";
import { day, dollars } from "@/lib/dashboard/format";

import { Meter } from "@/stats/panel/ui";

import { Button, Card } from "../controls";

/**
 * The account's spend limits as the gate reads them: whether its free first
 * build is used, each limit in force with what it has spent against it, and
 * a way to give the first build back. The person never sees a limit; their
 * dashboard says only that their AI use is paused, while it is.
 */
export function SpendCard({ data, pending, run }: { data: UserDetailPayload; pending: boolean; run: (act: () => ReturnType<typeof resetFirstBuild>) => void }) {
  const { user, spend } = data;
  const lines = limitsInForce(spend);

  return (
    <Card
      title="AI limits"
      def={
        spend.firstBuildDone
          ? "The month counts only spend after the free first build."
          : "Until the free first build finishes, the first build allowance applies in place of the monthly and daily limits."
      }
    >
      <ul className="space-y-1.5 text-[13px] text-[color:var(--color-ink)]">
        <li>
          <span className="text-[color:var(--color-muted)]">Free first build: </span>
          {spend.firstBuildDone ? `used${user.firstBuildAt ? `, finished ${day(user.firstBuildAt)}` : ""}` : "not finished"}
        </li>
        {spend.dailyLimitMicros === null ? (
          <li>
            <span className="text-[color:var(--color-muted)]">Daily limit: </span>off
          </li>
        ) : null}
        {lines.map((l) => (
          <li key={l.label} className="pt-1.5 tabular-nums">
            <div className="mb-1 flex items-baseline justify-between gap-3">
              <span className="text-[color:var(--color-muted)]">{l.label}</span>
              <span>
                {dollars(l.spentMicros)} of {dollars(l.limitMicros)}
                {l.reached ? <span style={{ color: "var(--color-negative)" }}>, paused</span> : null}
              </span>
            </div>
            <Meter used={l.spentMicros} limit={l.limitMicros} label={l.label} wide />
          </li>
        ))}
      </ul>
      <div className="mt-3">
        <Button
          type="button"
          disabled={pending}
          onClick={() => {
            if (window.confirm("Give this account its free first build again? The first build allowance applies again, and the monthly limit waits until its next memory build finishes.")) run(() => resetFirstBuild(user.id));
          }}
        >
          Reset the free first build
        </Button>
      </div>
    </Card>
  );
}
