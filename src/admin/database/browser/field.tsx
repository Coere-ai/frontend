"use client";

import { useId } from "react";

import type { BrowserColumn } from "@/lib/admin/db/types";

import { fieldClass, fieldStyle, Toggle } from "../../controls";
import { LockIcon } from "../map/icons";

/**
 * One column in the edit panel, with the input its type wants: a switch
 * for a boolean, a number field, a date and time picker, a uuid field, a
 * list for an enum, and a JSON editor that says when the text is not JSON.
 * A nullable column has a NULL box. Hidden columns and emails show what
 * they are and take nothing.
 */

export type FieldValue = string | boolean | null;

interface Props {
  column: BrowserColumn;
  value: FieldValue;
  onChange: (v: FieldValue) => void;
  disabled: boolean;
  required: boolean;
  error: string | null;
  /** What a masked email or a hidden column shows. */
  display?: string;
}

const mono = "font-mono text-[12.5px]";

export function Field({ column: c, value, onChange, disabled, required, error, display }: Props) {
  const id = useId();
  const locked = c.hidden || c.email;
  const isNull = value === null;
  const head = (
    <div className="mb-1.5 flex items-center gap-2">
      <label htmlFor={id} className="min-w-0 truncate text-[12.5px] text-[color:var(--color-ink)]">
        {c.name}
      </label>
      <span className="font-mono text-[11px] text-[color:var(--color-muted-soft)]">{c.short}</span>
      {required ? <span className="text-[11px] text-[color:var(--color-muted-soft)]">required</span> : null}
      {!c.notNull && !locked && !disabled ? (
        <label className="ml-auto flex items-center gap-1.5 text-[11px] text-[color:var(--color-muted)]">
          <input type="checkbox" checked={isNull} onChange={(e) => onChange(e.target.checked ? null : c.kind === "boolean" ? false : "")} className="accent-[color:var(--color-chart)]" />
          NULL
        </label>
      ) : null}
    </div>
  );

  if (locked) {
    return (
      <div>
        {head}
        <div id={id} className={`${fieldClass} flex items-center gap-2 ${mono} text-[color:var(--color-muted)]`} style={fieldStyle}>
          {c.hidden ? <LockIcon className="h-3.5 w-3.5" /> : null}
          <span className="truncate">{c.hidden ? "Hidden" : (display ?? "NULL")}</span>
        </div>
      </div>
    );
  }

  const text = typeof value === "string" ? value : "";
  const common = { id, disabled: disabled || isNull, "aria-invalid": error ? true : undefined, style: fieldStyle } as const;
  let input: React.ReactNode;
  switch (c.kind) {
    case "boolean":
      input = isNull ? (
        <div className={`${fieldClass} ${mono} text-[color:var(--color-muted-soft)]`} style={fieldStyle}>
          NULL
        </div>
      ) : (
        <Toggle id={id} on={value === true} onChange={(v) => onChange(v)} disabled={disabled} />
      );
      break;
    case "enum":
      input = (
        <select {...common} value={text} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} ${mono}`}>
          {text === "" ? <option value="">Pick one</option> : null}
          {(c.enumValues ?? []).map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      );
      break;
    case "timestamp":
      input = <input {...common} type="datetime-local" step={1} value={text} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} ${mono} [color-scheme:dark]`} />;
      break;
    case "date":
      input = <input {...common} type="date" value={text} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} ${mono} [color-scheme:dark]`} />;
      break;
    case "json":
    case "array":
      input = (
        <textarea
          {...common}
          spellCheck={false}
          rows={Math.min(14, Math.max(3, text.split("\n").length))}
          value={isNull ? "" : text}
          placeholder={isNull ? "NULL" : undefined}
          onChange={(e) => onChange(e.target.value)}
          className={`${fieldClass} ${mono} resize-y leading-[1.55]`}
        />
      );
      break;
    case "integer":
    case "number":
      input = <input {...common} inputMode={c.kind === "integer" ? "numeric" : "decimal"} value={isNull ? "" : text} placeholder={isNull ? "NULL" : undefined} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} ${mono} tabular-nums`} />;
      break;
    case "bytes":
      input = (
        <div className={`${fieldClass} ${mono} text-[color:var(--color-muted-soft)]`} style={fieldStyle}>
          Bytes are not edited here.
        </div>
      );
      break;
    default: {
      const long = text.length > 72 || text.includes("\n");
      input = long ? (
        <textarea {...common} rows={Math.min(10, Math.max(3, Math.ceil(text.length / 64)))} value={text} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} ${mono} resize-y leading-[1.55]`} />
      ) : (
        <input {...common} spellCheck={false} value={isNull ? "" : text} placeholder={isNull ? "NULL" : c.defaultValue ? `Default: ${c.defaultValue}` : undefined} onChange={(e) => onChange(e.target.value)} className={`${fieldClass} ${mono}`} />
      );
    }
  }
  return (
    <div>
      {head}
      {input}
      {error ? (
        <p className="mt-1 text-[11.5px]" style={{ color: "var(--color-negative)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
