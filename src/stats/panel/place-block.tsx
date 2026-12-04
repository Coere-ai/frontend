"use client";

import { useState } from "react";

import { EmptyCard, Table } from "./ui";

/** How many rows a block shows before "show all". Long enough to see a shape,
 *  short enough that the three blocks still fit on one screen. */
export const PREVIEW_ROWS = 8;

export type PlaceRow = {
  id: string;
  /** What the bar is called, flag included. */
  barLabel: string;
  views: number;
  /** The table's cells for this row, first column first. */
  cells: React.ReactNode[];
};

/**
 * One resolution of "where people are" as a table: the map above already
 * draws the shape, so the block adds the figures, not a second chart.
 * `expandable` adds the "show all" switch.
 */
export function PlaceBlock({
  title,
  head,
  rows,
  empty,
  expandable = false,
}: {
  title: string;
  head: string[];
  rows: PlaceRow[];
  empty: string;
  expandable?: boolean;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, PREVIEW_ROWS);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-[13px] font-medium text-[color:var(--color-ink)]">{title}</h4>
        {expandable && rows.length > PREVIEW_ROWS && (
          <button
            type="button"
            onClick={() => setAll((v) => !v)}
            className="text-[13px] text-[color:var(--color-muted)] transition-colors hover:text-[color:var(--color-ink)]"
          >
            {all ? "Show top only" : `Show all ${rows.length}`}
          </button>
        )}
      </div>
      {shown.length === 0 ? (
        <EmptyCard>{empty}</EmptyCard>
      ) : (
        <Table head={head} empty={empty} rows={shown.map((r) => r.cells)} />
      )}
    </div>
  );
}
