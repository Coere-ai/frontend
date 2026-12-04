"use client";

import { useState } from "react";

import { fieldClass, fieldStyle } from "../controls";

// The small parts the three Requests tabs share: the search box, Copy, a
// quiet link button, the labelled facts of an opened request, the filter
// labels, and the note shown before the migration runs. Colours come only
// from the panel's tokens.

/** A filter's label: its name, with its count only when it holds something worth acting on. */
export function filterLabel(label: string, count: number, counted: boolean): string {
  return counted && count > 0 ? `${label} ${count}` : label;
}

export const quiet = "block text-[12px] text-[color:var(--color-muted)]";
export const linkButton = "text-[12px] text-[color:var(--color-muted)] underline-offset-[3px] transition-colors hover:text-[color:var(--color-ink)] hover:underline disabled:opacity-50";

export function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="block w-full max-w-xs">
      <span className="sr-only">{label}</span>
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} className={fieldClass} style={fieldStyle} />
    </label>
  );
}

/** Copies a value, saying Copied for a moment. */
export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={linkButton}
      onClick={() =>
        navigator.clipboard.writeText(value).then(
          () => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          },
          () => setCopied(false),
        )
      }
    >
      {copied ? "Copied" : label}
    </button>
  );
}

/** The labelled facts of an opened request, two to a row on a wide screen. */
export function Facts({ items }: { items: Array<{ label: string; value: React.ReactNode }> }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map((f) => (
        <div key={f.label} className="min-w-0">
          <dt className="text-[12px] text-[color:var(--color-muted)]">{f.label}</dt>
          <dd className="mt-0.5 text-[13px] break-words text-[color:var(--color-ink)]">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Text a person wrote, kept as they wrote it: line breaks stay, nothing is read as markup. */
export function Written({ text }: { text: string }) {
  return <p className="text-[13px] leading-relaxed break-words whitespace-pre-wrap text-[color:var(--color-ink)]">{text}</p>;
}

export function NeedsMigration() {
  return (
    <p role="note" className="text-[13px] text-[color:var(--color-ink)]">
      Run migration 20261211000000_admin_round to take requests.
    </p>
  );
}

/** The first line of a message, cut to fit a table cell. */
export function firstLine(text: string, max = 80): string {
  const line = text.split("\n").find((l) => l.trim()) ?? "";
  return line.length > max ? `${line.slice(0, max - 3)}...` : line;
}
