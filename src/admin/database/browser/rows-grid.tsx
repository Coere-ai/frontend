"use client";

import type { BrowserColumn, BrowserRow, Cell } from "@/lib/admin/db/types";

import { LockIcon } from "../map/icons";
import { cellText, isLong, isMasked } from "./format";

/**
 * The rows of one page as a grid: a header per column with its type under
 * its name (click to sort), mono values, hidden columns as dots, emails
 * masked until clicked, long values cut with a way to the full view, and
 * times readable with the raw value on hover. A row opens the edit panel.
 */

export interface GridProps {
  columns: BrowserColumn[];
  rows: BrowserRow[];
  sort: string | null;
  desc: boolean;
  onSort: (column: string) => void;
  /** Row keys picked for delete, as JSON; null when rows cannot be picked. */
  picked: Set<string> | null;
  onPick: (keyJson: string, on: boolean) => void;
  onPickAll: (on: boolean) => void;
  onOpen: (row: BrowserRow) => void;
  onReveal: (row: BrowserRow, column: string) => void;
  onFull: (row: BrowserRow, column: string, value: Cell) => void;
}

const SORTABLE = new Set(["text", "uuid", "integer", "number", "timestamp", "date", "time", "enum", "network", "boolean"]);

export function RowsGrid({ columns, rows, sort, desc, onSort, picked, onPick, onPickAll, onOpen, onReveal, onFull }: GridProps) {
  const keyed = rows.filter((r) => r.key);
  const all = picked !== null && keyed.length > 0 && keyed.every((r) => picked.has(JSON.stringify(r.key)));
  return (
    <div className="overflow-auto" style={{ maxHeight: "min(70vh, 720px)" }}>
      <table className="w-max min-w-full border-separate border-spacing-0 text-[12.5px]">
        <thead className="sticky top-0 z-[1]" style={{ background: "var(--color-surface)" }}>
          <tr>
            {picked ? (
              <th className="w-9 border-b px-3" style={{ borderColor: "var(--color-border)" }}>
                <input type="checkbox" aria-label="Pick every row on this page" checked={all} onChange={(e) => onPickAll(e.target.checked)} className="accent-[color:var(--color-chart)]" />
              </th>
            ) : null}
            {columns.map((c) => {
              const can = !c.hidden && SORTABLE.has(c.kind);
              const on = sort === c.name;
              return (
                <th key={c.name} className="border-b px-3 py-2 text-left align-bottom font-normal" style={{ borderColor: "var(--color-border)" }} aria-sort={on ? (desc ? "descending" : "ascending") : undefined}>
                  <button type="button" disabled={!can} onClick={() => onSort(c.name)} className="group flex flex-col items-start gap-0.5 text-left disabled:cursor-default">
                    <span className={`flex items-center gap-1 whitespace-nowrap ${on ? "text-[color:var(--color-ink)]" : "text-[color:var(--color-muted)] group-enabled:group-hover:text-[color:var(--color-ink)]"}`}>
                      {c.name}
                      {on ? <span aria-hidden className="text-[10px]">{desc ? "▼" : "▲"}</span> : null}
                    </span>
                    <span className="font-mono text-[10.5px] whitespace-nowrap text-[color:var(--color-muted-soft)]">{c.short}</span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const k = r.key ? JSON.stringify(r.key) : null;
            return (
              <tr key={k ?? i} className="cursor-pointer hover:bg-[color:var(--color-canvas-soft)]" onClick={() => onOpen(r)}>
                {picked ? (
                  <td className="border-b px-3" style={{ borderColor: "var(--color-rule-subtle)" }} onClick={(e) => e.stopPropagation()}>
                    {k ? <input type="checkbox" aria-label="Pick this row" checked={picked.has(k)} onChange={(e) => onPick(k, e.target.checked)} className="accent-[color:var(--color-chart)]" /> : null}
                  </td>
                ) : null}
                {columns.map((c) => (
                  <td key={c.name} className="max-w-[320px] border-b px-3 py-2" style={{ borderColor: "var(--color-rule-subtle)" }}>
                    <CellView column={c} row={r} onReveal={onReveal} onFull={onFull} />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CellView({ column: c, row, onReveal, onFull }: { column: BrowserColumn; row: BrowserRow; onReveal: GridProps["onReveal"]; onFull: GridProps["onFull"] }) {
  if (c.hidden)
    return (
      <span className="flex items-center gap-1.5 font-mono text-[color:var(--color-muted-soft)]" title="Hidden">
        <LockIcon className="h-3 w-3" />
        ••••••
      </span>
    );
  const v = row.cells[c.name] ?? null;
  const shown = cellText(c, v);
  if (isMasked(v))
    return (
      <button
        type="button"
        title={row.key ? "Show" : undefined}
        disabled={!row.key}
        onClick={(e) => {
          e.stopPropagation();
          onReveal(row, c.name);
        }}
        className="font-mono whitespace-nowrap text-[color:var(--color-muted)] underline decoration-dotted underline-offset-4 hover:text-[color:var(--color-ink)] disabled:no-underline"
      >
        {shown.text}
      </button>
    );
  const long = isLong(v);
  return (
    <span className="group/cell flex min-w-0 items-center gap-1.5">
      <span title={shown.title} className={`truncate font-mono whitespace-nowrap ${shown.quiet ? "text-[color:var(--color-muted-soft)]" : "text-[color:var(--color-ink)]"}`}>
        {shown.text}
      </span>
      {long ? (
        <button
          type="button"
          aria-label={`Show all of ${c.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onFull(row, c.name, v);
          }}
          className="shrink-0 rounded px-1 text-[11px] text-[color:var(--color-muted)] opacity-0 group-hover/cell:opacity-100 hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)] focus:opacity-100"
        >
          View
        </button>
      ) : null}
    </span>
  );
}
