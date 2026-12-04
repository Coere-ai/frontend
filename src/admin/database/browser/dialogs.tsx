"use client";

import { useEffect, useId, useRef } from "react";

import type { RowKey } from "@/lib/admin/db/types";

/**
 * The browser's two dialogs: the delete confirm, which names the table and
 * each row's key with Cancel focused, and the full view of one long value.
 * Both are native modal dialogs, so focus stays inside and Esc closes.
 */

function useModal() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return ref;
}

const dialogClass = "m-auto rounded-2xl border p-5 text-[color:var(--color-ink)] backdrop:bg-black/60";
const dialogStyle = { borderColor: "var(--color-border)", background: "var(--color-surface)" } as const;

/** A key as the dialog writes it: `id = 42`. */
export const keyLine = (key: RowKey): string =>
  Object.entries(key)
    .map(([k, v]) => `${k} = ${String(v)}`)
    .join(", ");

export function ConfirmDelete({ table, keys, pending, onCancel, onDelete }: { table: string; keys: RowKey[]; pending: boolean; onCancel: () => void; onDelete: () => void }) {
  const ref = useModal();
  const cancel = useRef<HTMLButtonElement>(null);
  const title = useId();
  useEffect(() => cancel.current?.focus(), []);
  const shown = keys.slice(0, 5);
  return (
    <dialog
      ref={ref}
      aria-labelledby={title}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className={`${dialogClass} w-[min(30rem,calc(100vw-32px))]`}
      style={dialogStyle}
    >
      <h2 id={title} className="text-[16px] font-medium">
        Delete {keys.length === 1 ? "this row" : `${keys.length} rows`} from {table}?
      </h2>
      <ul className="mt-3 space-y-1 font-mono text-[12px] text-[color:var(--color-muted)]">
        {shown.map((k) => (
          <li key={keyLine(k)} className="truncate">
            {keyLine(k)}
          </li>
        ))}
        {keys.length > shown.length ? <li className="font-sans">and {keys.length - shown.length} more</li> : null}
      </ul>
      <div className="mt-5 flex justify-end gap-2">
        <button
          ref={cancel}
          type="button"
          autoFocus
          onClick={onCancel}
          className="rounded-lg border px-3 py-1.5 text-[13px] outline-none hover:bg-[color:var(--color-raised)] focus:ring-2 focus:ring-[color:var(--color-chart)]"
          style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)" }}
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={onDelete}
          className="rounded-lg border px-3 py-1.5 text-[13px] font-medium hover:opacity-90 disabled:opacity-50"
          style={{ background: "var(--color-negative)", borderColor: "var(--color-negative)", color: "#fff" }}
        >
          {pending ? "Deleting" : "Delete"}
        </button>
      </div>
    </dialog>
  );
}

export function FullView({ title, text, onClose }: { title: string; text: string | null; onClose: () => void }) {
  const ref = useModal();
  const head = useId();
  return (
    <dialog
      ref={ref}
      aria-labelledby={head}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={`${dialogClass} flex max-h-[80vh] w-[min(48rem,calc(100vw-32px))] flex-col`}
      style={dialogStyle}
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id={head} className="truncate font-mono text-[13px] text-[color:var(--color-muted)]">
          {title}
        </h2>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            disabled={text === null}
            onClick={() => text !== null && void navigator.clipboard?.writeText(text).catch(() => {})}
            className="rounded-lg border px-2.5 py-1 text-[12px] hover:bg-[color:var(--color-raised)] disabled:opacity-50"
            style={{ borderColor: "var(--color-border)" }}
          >
            Copy
          </button>
          <button type="button" autoFocus onClick={onClose} className="rounded-lg border px-2.5 py-1 text-[12px] hover:bg-[color:var(--color-raised)]" style={{ borderColor: "var(--color-border)" }}>
            Close
          </button>
        </div>
      </div>
      <pre className="min-h-0 flex-1 overflow-auto rounded-lg p-3 font-mono text-[12px] leading-[1.6] break-words whitespace-pre-wrap" style={{ background: "var(--color-canvas)" }}>
        {text ?? "Loading…"}
      </pre>
    </dialog>
  );
}
