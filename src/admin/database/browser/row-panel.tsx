"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";

import { insertRow, updateRow } from "@/app/(app)/admin/database/actions";
import { deleteElsewhere } from "@/lib/admin/db/policy";
import type { BrowserColumn, RowKey, RowPayload, SchemaTable } from "@/lib/admin/db/types";
import { coerce } from "@/lib/admin/db/values";

import { Button } from "../../controls";
import { getJson } from "../../tools/server";
import { CloseIcon } from "../map/icons";
import { keyLine } from "./dialogs";
import { Field, type FieldValue } from "./field";
import { fieldStart, isMasked } from "./format";

/**
 * The edit panel: one field per column, the row read whole by its key.
 * Save sends only the fields that changed, by the row's primary key; a new
 * row sends only the fields filled in, so defaults stay defaults. Each
 * value is checked here with the server's own rules first, so a mistake
 * shows under its field. With Read only on, it shows the row and changes
 * nothing.
 */

export type PanelMode = { kind: "edit"; key: RowKey } | { kind: "insert" };

/** A field's value as the server takes it: a local time becomes an instant, the rest goes as typed. */
function outgoing(c: BrowserColumn, v: FieldValue): unknown {
  if (v === null) return null;
  if (c.kind === "timestamp" && typeof v === "string" && v) return new Date(v).toISOString();
  return v;
}

function startOf(c: BrowserColumn): FieldValue {
  if (c.kind === "boolean") return c.defaultValue === "true";
  return c.notNull || c.defaultValue !== null ? "" : null;
}

export function RowPanel({
  table,
  mode,
  readOnly,
  onClose,
  onSaved,
  onDelete,
}: {
  table: SchemaTable;
  mode: PanelMode;
  readOnly: boolean;
  onClose: () => void;
  onSaved: (notice: string) => void;
  onDelete: (key: RowKey) => void;
}) {
  const title = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [row, setRow] = useState<RowPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, FieldValue>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const editing = mode.kind === "edit";
  const keyParam = editing ? JSON.stringify(mode.key) : null;

  useEffect(() => {
    heading.current?.focus();
    if (!keyParam) return;
    const ctl = new AbortController();
    getJson<RowPayload>(`/api/admin/database/row?table=${encodeURIComponent(table.name)}&key=${encodeURIComponent(keyParam)}`, ctl.signal)
      .then(setRow)
      .catch((e: unknown) => {
        if (!(e instanceof DOMException)) setLoadError(e instanceof Error ? e.message : "Could not read the row.");
      });
    return () => ctl.abort();
  }, [table.name, keyParam]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const startValue = (c: BrowserColumn): FieldValue => (editing ? (row ? fieldStart(c, row.cells[c.name] ?? null) : null) : startOf(c));
  const valueOf = (c: BrowserColumn): FieldValue => (c.name in edits ? edits[c.name]! : startValue(c));
  const changed = table.columns.filter((c) => c.name in edits && edits[c.name] !== startValue(c));
  const canWrite = !readOnly && (editing ? table.rights.update : table.rights.insert);
  const elsewhere = deleteElsewhere(table.name);

  const save = () => {
    const out: Record<string, unknown> = {};
    const errs: Record<string, string> = {};
    for (const c of changed) {
      const v = outgoing(c, edits[c.name]!);
      const r = coerce(c, v);
      if (!r.ok) errs[c.name] = r.error;
      else out[c.name] = v;
    }
    if (!editing) for (const c of table.columns) if (c.notNull && c.defaultValue === null && !(c.name in out) && !errs[c.name]) errs[c.name] = `${c.name} is required.`;
    setErrors(errs);
    if (Object.keys(errs).length) return;
    if (editing && Object.keys(out).length === 0) return setMessage("Nothing changed.");
    start(async () => {
      const r = await (editing ? updateRow({ table: table.name, key: mode.key, changes: out }) : insertRow({ table: table.name, values: out })).catch(() => ({ ok: false as const, error: "That did not reach the server. Try again." }));
      if (r.ok) onSaved(r.notice);
      else setMessage(r.error);
    });
  };

  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden />
      <section role="dialog" aria-modal="true" aria-labelledby={title} className="relative flex h-full w-[min(520px,100vw)] flex-col border-l" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
        <header className="flex items-start justify-between gap-3 px-5 pt-5 pb-4">
          <div className="min-w-0">
            <h2 id={title} ref={heading} tabIndex={-1} className="text-[16px] font-medium text-[color:var(--color-ink)] outline-none">
              {editing ? "Edit row" : "New row"}
            </h2>
            <p className="mt-1 truncate font-mono text-[12px] text-[color:var(--color-muted)]">{editing ? `${table.name}  ${keyLine(mode.key)}` : table.name}</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded-md p-1 text-[color:var(--color-muted)] hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)]">
            <CloseIcon className="h-4 w-4" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
          {readOnly ? <p className="mb-4 text-[12.5px] text-[color:var(--color-muted)]">Read only is on.</p> : null}
          {loadError ? (
            <p role="alert" className="text-[13px]" style={{ color: "var(--color-negative)" }}>
              {loadError}
            </p>
          ) : editing && !row ? (
            <p className="text-[13px] text-[color:var(--color-muted)]">Loading…</p>
          ) : (
            <div className="space-y-4">
              {table.columns.map((c) => {
                const raw = editing ? row?.cells[c.name] ?? null : null;
                return (
                  <Field
                    key={c.name}
                    column={c}
                    value={valueOf(c)}
                    display={isMasked(raw) ? raw.text : undefined}
                    onChange={(v) => {
                      setEdits((e) => ({ ...e, [c.name]: v }));
                      setMessage(null);
                    }}
                    disabled={!canWrite || (editing && c.pk)}
                    required={!editing && c.notNull && c.defaultValue === null}
                    error={errors[c.name] ?? null}
                  />
                );
              })}
            </div>
          )}
        </div>
        <footer className="flex flex-wrap items-center gap-2 border-t px-5 py-3" style={{ borderColor: "var(--color-rule-subtle)" }}>
          {editing && !readOnly && table.rights.delete ? (
            <button type="button" onClick={() => onDelete(mode.key)} className="rounded-lg px-2 py-1.5 text-[13px] hover:bg-[color:var(--color-raised)]" style={{ color: "var(--color-negative)" }}>
              Delete row
            </button>
          ) : null}
          {editing && elsewhere && table.name === "profiles" && typeof mode.key.id === "string" ? (
            <Link href={`/admin/users/${mode.key.id}`} className="rounded-lg px-2 py-1.5 text-[13px] text-[color:var(--color-muted)] hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)]">
              Delete account on its page
            </Link>
          ) : null}
          <span role="status" aria-live="polite" className="min-w-0 flex-1 truncate text-right text-[12px] text-[color:var(--color-muted)]">
            {message}
          </span>
          <Button type="button" onClick={onClose}>
            {canWrite ? "Cancel" : "Close"}
          </Button>
          {canWrite ? (
            <Button type="button" strong disabled={pending || (editing && changed.length === 0)} onClick={save}>
              {pending ? "Saving" : editing ? "Save" : "Add row"}
            </Button>
          ) : null}
        </footer>
      </section>
    </div>
  );
}
