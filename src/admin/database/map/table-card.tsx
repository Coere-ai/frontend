"use client";

import { memo } from "react";

import type { BrowserColumn, SchemaTable } from "@/lib/admin/db/types";

import { Diamond, HashIcon, KeyIcon, LinkIcon, LockIcon, MoreIcon, TableIcon } from "./icons";
import type { Box } from "./layout";

/**
 * One table on the map: its name, then a row per column with its marks and
 * its type on the right in mono. The menu shows on hover or focus. Drawn
 * once per change of its own props (memo), so a drag repaints one card.
 * `tone` is how the selection treats it: picked, linked to the pick, or
 * dimmed because it has nothing to do with it.
 */

export type CardTone = "plain" | "picked" | "linked" | "dim";

interface Props {
  table: SchemaTable;
  box: Box;
  tone: CardTone;
  /** Columns to light: the hovered column and those its lines join, or the pick's keys. */
  lit: ReadonlySet<string> | null;
  /** Columns the search matched. */
  found: ReadonlySet<string> | null;
  onDown: (e: React.PointerEvent, name: string) => void;
  /** A column, the table itself (column null), or nothing (table ""). */
  onHoverColumn: (table: string, column: string | null) => void;
  onMenu: (name: string, at: { x: number; y: number }) => void;
  onOpen: (name: string) => void;
}

function Marks({ c }: { c: BrowserColumn }) {
  const numericKey = c.pk && (c.kind === "integer" || c.kind === "number");
  return (
    <>
      <span className="flex w-4 shrink-0 justify-center">
        {c.pk ? <KeyIcon className="h-3.5 w-3.5 text-[color:var(--color-ink)]" title="Primary key" /> : c.fk ? <LinkIcon className="h-3.5 w-3.5" title={`Foreign key to ${c.fk.table}.${c.fk.column}`} /> : null}
      </span>
      <span className="flex w-3.5 shrink-0 justify-center">
        {numericKey ? <HashIcon className="h-3 w-3" title="Numeric id" /> : <Diamond filled={c.notNull} title={c.notNull ? "Not null" : "Nullable"} />}
      </span>
    </>
  );
}

export const TableCard = memo(function TableCard({ table, box, tone, lit, found, onDown, onHoverColumn, onMenu, onOpen }: Props) {
  return (
    <div
      data-map-stop
      data-table={table.name}
      role="button"
      tabIndex={0}
      aria-label={`${table.name}, ${table.columns.length} columns`}
      aria-pressed={tone === "picked"}
      className={`db-card group absolute select-none rounded-[10px] border ${tone === "dim" ? "db-card-dim" : ""}`}
      data-tone={tone}
      style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
      onPointerDown={(e) => onDown(e, table.name)}
      onDoubleClick={() => onOpen(table.name)}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen(table.name);
      }}
      onPointerEnter={() => onHoverColumn(table.name, null)}
      onPointerLeave={() => onHoverColumn("", null)}
    >
      <div className="flex h-10 items-center gap-2 border-b px-3" style={{ borderColor: "var(--color-rule-subtle)" }} onPointerEnter={() => onHoverColumn(table.name, null)}>
        <TableIcon className="h-3.5 w-3.5 shrink-0 text-[color:var(--color-muted-soft)]" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[color:var(--color-ink)]">{table.name}</span>
        <button
          type="button"
          aria-label={`More for ${table.name}`}
          className="db-card-more -mr-1 rounded-md p-1 text-[color:var(--color-muted)] hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)]"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            onMenu(table.name, { x: r.right, y: r.bottom });
          }}
        >
          <MoreIcon className="h-4 w-4" />
        </button>
      </div>
      <div className="py-0.5">
        {table.columns.map((c) => (
          <div
            key={c.name}
            className="db-row flex h-[26px] items-center gap-1.5 px-2.5 text-[12.5px]"
            data-lit={lit?.has(c.name) ? "true" : undefined}
            data-found={found?.has(c.name) ? "true" : undefined}
            onPointerEnter={() => onHoverColumn(table.name, c.name)}
          >
            <span className="flex shrink-0 items-center gap-1 text-[color:var(--color-muted-soft)]">
              <Marks c={c} />
            </span>
            <span className={`min-w-0 flex-1 truncate ${c.pk ? "text-[color:var(--color-ink)]" : "text-[color:var(--color-muted)]"}`}>{c.name}</span>
            {c.hidden ? <LockIcon className="h-3 w-3 shrink-0 text-[color:var(--color-muted-soft)]" title="Hidden in the browser" /> : null}
            <span className="shrink-0 font-mono text-[11.5px] text-[color:var(--color-muted-soft)]">{c.short}</span>
          </div>
        ))}
      </div>
    </div>
  );
});
