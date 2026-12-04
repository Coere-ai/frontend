"use client";

import { useId, useMemo, useState } from "react";

import type { SchemaTable } from "@/lib/admin/db/types";

import { SearchIcon } from "./icons";

/**
 * The map's search: a table or a column by any part of its name. Typing
 * dims the tables that do not match (the map reads `query`); Enter or a
 * click on a result focuses it. A combobox with a listbox, as Spotlight is.
 */

export interface Hit {
  table: string;
  column: string | null;
}

export function searchSchema(tables: SchemaTable[], query: string, max = 8): Hit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  // An exact name first, then names that start with the words, then the shortest.
  const rank = (n: string) => (n === q ? 0 : n.startsWith(q) ? 1 : 2);
  const byTable = tables.filter((t) => t.name.includes(q)).sort((a, b) => rank(a.name) - rank(b.name) || a.name.length - b.name.length || a.name.localeCompare(b.name));
  const byColumn = tables.flatMap((t) => t.columns.filter((c) => c.name.includes(q)).map((c) => ({ table: t.name, column: c.name })));
  byColumn.sort((a, b) => Number(a.column !== q) - Number(b.column !== q) || a.table.localeCompare(b.table));
  return [...byTable.map((t) => ({ table: t.name, column: null })), ...byColumn].slice(0, max);
}

export function MapSearch({ tables, query, onQuery, onPick }: { tables: SchemaTable[]; query: string; onQuery: (q: string) => void; onPick: (hit: Hit) => void }) {
  const hits = useMemo(() => searchSchema(tables, query), [tables, query]);
  const [lit, setLit] = useState(0);
  const list = useId();
  const at = Math.min(lit, Math.max(0, hits.length - 1));
  const pick = (h: Hit | undefined) => {
    if (!h) return;
    onPick(h);
  };
  return (
    <div data-map-stop className="relative w-[min(280px,calc(100vw-120px))]">
      <div className="flex items-center gap-2 rounded-lg border px-2.5 focus-within:border-[color:var(--color-muted-soft)]" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
        <SearchIcon className="h-3.5 w-3.5 shrink-0 text-[color:var(--color-muted-soft)]" />
        <input
          role="combobox"
          aria-expanded={hits.length > 0}
          aria-controls={list}
          aria-activedescendant={hits.length ? `${list}-${at}` : undefined}
          aria-label="Search tables and columns"
          placeholder="Search tables and columns"
          value={query}
          onChange={(e) => {
            onQuery(e.target.value);
            setLit(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setLit((i) => Math.min(hits.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setLit((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter") pick(hits[at]);
            else if (e.key === "Escape") onQuery("");
          }}
          className="h-8 w-full bg-transparent text-[12.5px] text-[color:var(--color-ink)] outline-none focus-visible:outline-none placeholder:text-[color:var(--color-muted-soft)]"
        />
      </div>
      {hits.length ? (
        <ul id={list} role="listbox" className="absolute top-10 left-0 z-20 w-full overflow-hidden rounded-lg border py-1 shadow-xl" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
          {hits.map((h, i) => (
            <li
              key={`${h.table}.${h.column ?? ""}`}
              id={`${list}-${i}`}
              role="option"
              aria-selected={i === at}
              onPointerEnter={() => setLit(i)}
              onPointerDown={(e) => {
                e.preventDefault();
                pick(h);
              }}
              className="flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-[12.5px]"
              style={{ background: i === at ? "var(--color-raised)" : undefined }}
            >
              <span className="min-w-0 truncate text-[color:var(--color-ink)]">
                {h.column ? (
                  <>
                    <span className="text-[color:var(--color-muted)]">{h.table}.</span>
                    {h.column}
                  </>
                ) : (
                  h.table
                )}
              </span>
              <span className="shrink-0 text-[11.5px] text-[color:var(--color-muted-soft)]">{h.column ? "Column" : "Table"}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
