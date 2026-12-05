"use client";

import { useState } from "react";

import { resetEverything } from "@/app/(app)/admin/users/actions";
import type { AdminResult } from "@/lib/admin/action";
import { FULL_RESET_LINES, FULL_RESET_STATUS_WORDS, fullResetStatus, fullResetTitle } from "@/lib/admin/full-reset";
import type { UserDetailPayload } from "@/lib/admin/types";
import { ago } from "@/lib/dashboard/format";
import { StatusDot } from "@/stats/panel/parts";

import { Button, Card } from "../controls";
import { definitionOf } from "../metrics/registry";
import { ResetDialog } from "./memory-reset";

/**
 * Reset everything on one account's page (docs/admin.md 5.3), below Reset
 * memory: the person starts over like a fresh install, saving chats and
 * building memory again. The button opens the same plain confirm with
 * Cancel focused: what goes and what stays, a line each. Reset everything
 * there runs the server action with an explicit confirm. Under it, the
 * last full reset: waiting for the extension until its Coere says it
 * applied it, then applied. The page reads the account again every minute.
 */
export function FullResetCard({ data, pending, run }: { data: UserDetailPayload; pending: boolean; run: (act: () => Promise<AdminResult>) => void }) {
  const { user } = data;
  const [asking, setAsking] = useState(false);
  const status = fullResetStatus(data.fullReset);
  const at = data.fullReset.appliedAt ?? data.fullReset.at;

  return (
    <Card title="Reset everything" def={definitionOf("users.reset-everything")}>
      <Button type="button" disabled={pending} onClick={() => setAsking(true)}>
        Reset everything
      </Button>
      {status === "none" ? (
        <p className="mt-3 text-[13px] text-[color:var(--color-muted)]">Never reset.</p>
      ) : (
        <p className="mt-3 text-[13px] text-[color:var(--color-ink)]">
          <StatusDot tone={status === "applied" ? "positive" : "warning"}>
            <span>
              {FULL_RESET_STATUS_WORDS[status]}
              {at ? <span className="text-[color:var(--color-muted)]">{`, ${ago(at)}`}</span> : null}
            </span>
          </StatusDot>
        </p>
      )}
      {asking ? (
        <ResetDialog
          title={fullResetTitle(user)}
          lines={FULL_RESET_LINES}
          action="Reset everything"
          pending={pending}
          onCancel={() => setAsking(false)}
          onReset={() => {
            setAsking(false);
            run(() => resetEverything({ userId: user.id, confirm: true }));
          }}
        />
      ) : null}
    </Card>
  );
}
