"use client";

import { useEffect, useId, useRef, useState } from "react";

import { resetMemory } from "@/app/(app)/admin/users/actions";
import type { AdminResult } from "@/lib/admin/action";
import { RESET_LINES, RESET_STATUS_WORDS, resetStatus, resetTitle } from "@/lib/admin/memory-reset";
import type { UserDetailPayload } from "@/lib/admin/types";
import { ago } from "@/lib/dashboard/format";
import { StatusDot } from "@/stats/panel/parts";

import { Button, Card } from "../controls";
import { definitionOf } from "../metrics/registry";

/**
 * Reset memory on one account's page (docs/admin.md 5.2), for a person whose
 * build broke and who cannot start it again. The button opens a plain
 * confirm with Cancel focused: what goes and what stays, a line each.
 * Reset memory there runs the server action with an explicit confirm.
 * Under it, the last reset: waiting for the extension until its Coere
 * says it applied it, then applied. The page reads the account again every
 * minute, so the line moves on by itself.
 */
export function MemoryResetCard({ data, pending, run }: { data: UserDetailPayload; pending: boolean; run: (act: () => Promise<AdminResult>) => void }) {
  const { user } = data;
  const [asking, setAsking] = useState(false);
  const status = resetStatus(data.memoryReset);
  const at = data.memoryReset.appliedAt ?? data.memoryReset.at;

  return (
    <Card title="Reset memory" def={definitionOf("users.reset-memory")}>
      <Button type="button" disabled={pending} onClick={() => setAsking(true)}>
        Reset memory
      </Button>
      {status === "none" ? (
        <p className="mt-3 text-[13px] text-[color:var(--color-muted)]">Never reset.</p>
      ) : (
        <p className="mt-3 text-[13px] text-[color:var(--color-ink)]">
          <StatusDot tone={status === "applied" ? "positive" : "warning"}>
            <span>
              {RESET_STATUS_WORDS[status]}
              {at ? <span className="text-[color:var(--color-muted)]">{`, ${ago(at)}`}</span> : null}
            </span>
          </StatusDot>
        </p>
      )}
      {asking ? (
        <ResetDialog
          title={resetTitle(user)}
          lines={RESET_LINES}
          action="Reset memory"
          pending={pending}
          onCancel={() => setAsking(false)}
          onReset={() => {
            setAsking(false);
            run(() => resetMemory({ userId: user.id, confirm: true }));
          }}
        />
      ) : null}
    </Card>
  );
}

/** The confirm: the two lines, then Cancel (focused) and the action. Esc or Cancel closes it and nothing changes. Reset everything shows it too. */
export function ResetDialog({ title, lines, action, pending, onCancel, onReset }: { title: string; lines: readonly string[]; action: string; pending: boolean; onCancel: () => void; onReset: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    cancel.current?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onClose={onCancel}
      className="m-auto w-[min(30rem,calc(100vw-32px))] rounded-xl border p-5 text-[color:var(--color-ink)] backdrop:bg-black/60"
      style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}
    >
      <h2 id={titleId} className="text-[16px] font-medium">
        {title}
      </h2>
      <ul className="mt-3 space-y-1 text-[13px] leading-[1.5] text-[color:var(--color-muted)]">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button
          ref={cancel}
          type="button"
          autoFocus
          onClick={onCancel}
          className="rounded-lg border px-3 py-1.5 text-[13px] text-[color:var(--color-ink)] outline-none hover:bg-[color:var(--color-raised)] focus:ring-2 focus:ring-[color:var(--color-chart)]"
          style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)" }}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={onReset}
          className="rounded-lg border px-3 py-1.5 text-[13px] font-medium hover:opacity-90 disabled:opacity-50"
          style={{ background: "var(--color-negative)", borderColor: "var(--color-negative)", color: "#fff" }}
        >
          {action}
        </button>
      </div>
    </dialog>
  );
}
