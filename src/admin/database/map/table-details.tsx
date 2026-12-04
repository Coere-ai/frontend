"use client";

import type { DbRelation, SchemaTable } from "@/lib/admin/db/types";
import { bytes, whole } from "@/lib/dashboard/format";

import { Button } from "../../controls";
import { areaLabel, areaOf } from "../areas";
import { CloseIcon } from "./icons";

/**
 * The picked table, beside the map: its figures from the Database page's
 * own reader, what it points to and what points to it (each a way to that
 * table), and Browse rows.
 */
export function TableDetails({
  table,
  relations,
  onPick,
  onBrowse,
  onClose,
}: {
  table: SchemaTable;
  relations: DbRelation[];
  onPick: (name: string) => void;
  onBrowse: (name: string) => void;
  onClose: () => void;
}) {
  const out = relations.filter((r) => r.from === table.name);
  const into = relations.filter((r) => r.to === table.name);
  const figures: Array<[string, string]> = [
    ["Rows", table.rows === null ? "Not known" : whole(table.rows)],
    ["Size", table.bytes === null ? "Not known" : bytes(table.bytes)],
    ["Row Level Security", table.rls === null ? "Not known" : table.rls ? "On" : "Off"],
    ["Columns", whole(table.columns.length)],
  ];
  return (
    <aside
      data-map-stop
      aria-label={`${table.name} details`}
      className="absolute top-3 right-3 bottom-3 z-10 flex w-[min(300px,calc(100%-24px))] flex-col overflow-hidden rounded-xl border"
      style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}
    >
      <div className="flex items-start justify-between gap-2 px-4 pt-4 pb-3">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-medium text-[color:var(--color-ink)]">{table.name}</h3>
          <p className="mt-0.5 text-[12px] text-[color:var(--color-muted)]">{areaLabel(areaOf(table.name))}</p>
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className="rounded-md p-1 text-[color:var(--color-muted)] hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)]">
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          {figures.map(([k, v]) => (
            <div key={k}>
              <dt className="text-[11.5px] text-[color:var(--color-muted-soft)]">{k}</dt>
              <dd className="mt-0.5 font-mono text-[12.5px] text-[color:var(--color-ink)] tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        <Links title="Points to" items={out.map((r) => ({ key: `${r.fromColumn}>${r.to}.${r.toColumn}`, left: r.fromColumn, right: `${r.to}.${r.toColumn}`, table: r.to }))} onPick={onPick} />
        <Links title="Pointed at by" items={into.map((r) => ({ key: `${r.from}.${r.fromColumn}>${r.toColumn}`, left: `${r.from}.${r.fromColumn}`, right: r.toColumn, table: r.from }))} onPick={onPick} />
      </div>
      <div className="border-t px-4 py-3" style={{ borderColor: "var(--color-rule-subtle)" }}>
        <Button type="button" strong onClick={() => onBrowse(table.name)}>
          Browse rows
        </Button>
      </div>
    </aside>
  );
}

function Links({ title, items, onPick }: { title: string; items: { key: string; left: string; right: string; table: string }[]; onPick: (name: string) => void }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h4 className="mb-1.5 text-[11.5px] text-[color:var(--color-muted-soft)]">{title}</h4>
      <ul className="-mx-2">
        {items.map((it) => (
          <li key={it.key}>
            <button type="button" onClick={() => onPick(it.table)} className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-1 text-left font-mono text-[11.5px] hover:bg-[color:var(--color-raised)]">
              <span className="min-w-0 truncate text-[color:var(--color-muted)]">{it.left}</span>
              <span className="min-w-0 truncate text-[color:var(--color-ink)]">{it.right}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
