"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";

import { deleteAccount } from "@/app/(app)/admin/users/actions";
import { accountName, type DeletionPreview } from "@/lib/admin/account-deletion";

import { Button, Card, Status } from "../controls";
import { definitionOf } from "../metrics/registry";
import { getJson } from "../tools/server";

/**
 * Delete account on one account's page. The button reads what goes
 * (GET /api/admin/users/<id>/deletion) and opens a confirm dialog with
 * Cancel focused; Delete account there runs the self service deletion with
 * an explicit confirm. Esc or Cancel closes it and nothing changes.
 */
export function DeleteAccountCard({ userId }: { userId: string }) {
  const router = useRouter();
  const [preview, setPreview] = useState<DeletionPreview | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const open = () =>
    start(async () => {
      setMessage(null);
      try {
        setPreview(await getJson<DeletionPreview>(`/api/admin/users/${userId}/deletion`));
      } catch (err) {
        setMessage(err instanceof Error ? err.message : "Could not read the account.");
      }
    });

  const go = () =>
    start(async () => {
      if (!preview) return;
      const r = await deleteAccount({ userId: preview.id, confirm: true }).catch(() => ({ ok: false as const, error: "That did not reach the server. Try again." }));
      setPreview(null);
      if (r.ok) {
        setMessage(r.notice);
        router.push("/admin/users");
      } else setMessage(r.error);
    });

  return (
    <Card title="Delete account" def={definitionOf("users.delete-account")}>
      <Button type="button" disabled={pending} onClick={open}>
        Delete account
      </Button>
      <Status text={message} />
      {preview ? <DeleteDialog preview={preview} pending={pending} onCancel={() => setPreview(null)} onDelete={go} /> : null}
    </Card>
  );
}

/**
 * The confirm dialog, shared by the account page and the quick security
 * panel's look: what goes, then Cancel (focused) and Delete account. A
 * refused deletion shows why and offers Close alone.
 */
export function DeleteDialog({ preview, pending, onCancel, onDelete }: { preview: DeletionPreview; pending: boolean; onCancel: () => void; onDelete: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const title = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    cancel.current?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={title}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onClose={onCancel}
      className="m-auto w-[min(32rem,calc(100vw-32px))] rounded-2xl border p-5 text-[color:var(--color-ink)] backdrop:bg-black/60"
      style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}
    >
      <h2 id={title} className="text-[16px] font-medium">
        Delete {accountName(preview)}?
      </h2>
      <ul className="mt-3 space-y-1 text-[13px] leading-[1.5] text-[color:var(--color-muted)]">
        {preview.lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
        <li className="text-[color:var(--color-ink)]">This cannot be undone.</li>
      </ul>
      {preview.refusal ? (
        <p className="mt-3 text-[13px]" style={{ color: "var(--color-negative)" }}>
          {preview.refusal}
        </p>
      ) : null}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button
          ref={cancel}
          type="button"
          autoFocus
          onClick={onCancel}
          className="rounded-lg border px-3 py-1.5 text-[13px] text-[color:var(--color-ink)] outline-none hover:bg-[color:var(--color-raised)] focus:ring-2 focus:ring-[color:var(--color-chart)]"
          style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)" }}
        >
          {preview.refusal ? "Close" : "Cancel"}
        </button>
        {preview.refusal ? null : (
          <button
            type="button"
            disabled={pending}
            onClick={onDelete}
            className="rounded-lg border px-3 py-1.5 text-[13px] font-medium hover:opacity-90 disabled:opacity-50"
            style={{ background: "var(--color-negative)", borderColor: "var(--color-negative)", color: "#fff" }}
          >
            {pending ? "Deleting" : "Delete account"}
          </button>
        )}
      </div>
    </dialog>
  );
}
