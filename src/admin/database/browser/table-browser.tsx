"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";

import { deleteRows } from "@/app/(app)/admin/database/actions";
import { opsFor } from "@/lib/admin/db/rows-query";
import type { BrowserRow, Cell, FilterOp, RowKey, RowPayload, RowsPayload, SchemaPayload, SchemaTable } from "@/lib/admin/db/types";
import { whole } from "@/lib/dashboard/format";

import { Button, fieldClass, fieldStyle, Toggle } from "../../controls";
import { getJson } from "../../tools/server";
import { useAdminData } from "../../use-admin-data";
import { ConfirmDelete, FullView } from "./dialogs";
import { fullText, isCut } from "./format";
import { RowPanel, type PanelMode } from "./row-panel";
import { RowsGrid } from "./rows-grid";

/**
 * The table browser: every table on the left, the picked one's rows on the
 * right, 50 a page, sorted by any column, with one filter. Read only is on
 * each time the page opens; edits, new rows and deletes need it off, and
 * every one goes through the server actions, which check it all again.
 */

const OP_LABEL: Record<FilterOp, string> = {
  eq: "equals",
  neq: "is not",
  gt: "greater than",
  gte: "at least",
  lt: "less than",
  lte: "at most",
  contains: "contains",
  starts: "starts with",
  null: "is NULL",
  notnull: "is not NULL",
};

export function TableBrowser({ data, table, onTable }: { data: SchemaPayload; table: string | null; onTable: (name: string) => void }) {
  const [readOnly, setReadOnly] = useState(true);
  const [find, setFind] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const current = data.tables.find((t) => t.name === table) ?? null;
  const shown = data.tables.filter((t) => t.name.includes(find.trim().toLowerCase()));

  // Spotlight lights a table's row here (src/admin/metrics/jump.ts); that opens it.
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const open = (e: Event) => {
      const name = (e.target as HTMLElement).closest<HTMLElement>("[data-table]")?.dataset.table;
      if (name) onTable(name);
    };
    el.addEventListener("admin-jump", open);
    return () => el.removeEventListener("admin-jump", open);
  }, [onTable]);

  return (
    <div className="grid overflow-hidden rounded-2xl border lg:grid-cols-[220px_minmax(0,1fr)]" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <div className="flex max-h-[260px] flex-col border-b lg:max-h-[min(82vh,860px)] lg:border-r lg:border-b-0" style={{ borderColor: "var(--color-rule-subtle)" }}>
        <div className="p-2">
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a table" aria-label="Find a table" className={fieldClass} style={fieldStyle} />
        </div>
        <ul ref={list} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {shown.map((t) => (
            <li key={t.name}>
              <button
                id={`table-${t.name.replace(/_/g, "-")}`}
                data-table={t.name}
                type="button"
                onClick={() => onTable(t.name)}
                aria-current={t.name === table ? "true" : undefined}
                className={`admin-anchor block w-full truncate rounded-md px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${t.name === table ? "text-[color:var(--color-ink)]" : "text-[color:var(--color-muted)] hover:text-[color:var(--color-ink)]"}`}
                style={{ background: t.name === table ? "var(--color-raised)" : undefined }}
              >
                {t.name}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="min-w-0">
        {current ? (
          <TableView key={current.name} table={current} data={data} readOnly={readOnly} setReadOnly={setReadOnly} />
        ) : (
          <p className="p-6 text-[13px] text-[color:var(--color-muted)]">Pick a table.</p>
        )}
      </div>
    </div>
  );
}

function rowsUrl(table: string, page: number, sort: string | null, desc: boolean, filter: { column: string; op: FilterOp; value: string } | null): string {
  const p = new URLSearchParams({ table, page: String(page) });
  if (sort) p.set("sort", sort);
  if (desc) p.set("dir", "desc");
  if (filter) {
    p.set("col", filter.column);
    p.set("op", filter.op);
    p.set("val", filter.value);
  }
  return `/api/admin/database/rows?${p}`;
}

function TableView({ table, data, readOnly, setReadOnly }: { table: SchemaTable; data: SchemaPayload; readOnly: boolean; setReadOnly: (v: boolean) => void }) {
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<{ column: string | null; desc: boolean } | null>(null);
  const [filter, setFilter] = useState<{ column: string; op: FilterOp; value: string } | null>(null);
  const [filtering, setFiltering] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [panel, setPanel] = useState<PanelMode | null>(null);
  const [confirm, setConfirm] = useState<RowKey[] | null>(null);
  const [full, setFull] = useState<{ title: string; text: string | null } | null>(null);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const url = rowsUrl(table.name, page, sort?.column ?? null, sort?.desc ?? false, filter);
  const rows = useAdminData<RowsPayload>(url, { poll: false });
  const answer = rows.current ? rows.data : null;
  const writable = data.writes.ready && !readOnly;
  const canDelete = writable && table.rights.delete;

  const cells = useMemo(
    () =>
      (answer?.rows ?? []).map((r): BrowserRow => {
        const k = JSON.stringify(r.key);
        const extra = Object.fromEntries(Object.entries(revealed).filter(([id]) => id.startsWith(`${k}|`)).map(([id, v]) => [id.slice(k.length + 1), v as Cell]));
        return Object.keys(extra).length ? { ...r, cells: { ...r.cells, ...extra } } : r;
      }),
    [answer, revealed],
  );

  const keyUrl = (key: RowKey, extra = "") => `/api/admin/database/row?table=${encodeURIComponent(table.name)}&key=${encodeURIComponent(JSON.stringify(key))}${extra}`;

  const reveal = (row: BrowserRow, column: string) => {
    if (!row.key) return;
    const k = JSON.stringify(row.key);
    void getJson<RowPayload>(keyUrl(row.key, `&reveal=${encodeURIComponent(column)}`))
      .then((r) => typeof r.cells[column] === "string" && setRevealed((m) => ({ ...m, [`${k}|${column}`]: r.cells[column] as string })))
      .catch((e: unknown) => setNotice(e instanceof Error ? e.message : "Could not read the row."));
  };

  const openFull = (row: BrowserRow, column: string, value: Cell) => {
    const title = `${table.name}.${column}`;
    if (!isCut(value)) return setFull({ title, text: fullText(value) });
    if (!row.key) return setFull({ title, text: value.text });
    setFull({ title, text: null });
    void getJson<RowPayload>(keyUrl(row.key))
      .then((r) => setFull({ title, text: fullText(r.cells[column] ?? null) }))
      .catch((e: unknown) => setFull({ title, text: e instanceof Error ? e.message : "Could not read the row." }));
  };

  const runDelete = (keys: RowKey[]) =>
    start(async () => {
      const r = await deleteRows({ table: table.name, keys }).catch(() => ({ ok: false as const, error: "That did not reach the server. Try again." }));
      setConfirm(null);
      setPanel(null);
      setPicked(new Set());
      setNotice(r.ok ? r.notice : r.error);
      rows.reload();
    });

  const total = answer?.total ?? null;
  const from = page * 50;
  const visible = table.columns;

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3.5 pb-3">
        <h4 className="min-w-0 truncate text-[15px] font-medium text-[color:var(--color-ink)]">{table.name}</h4>
        {total !== null ? <span className="font-mono text-[12px] text-[color:var(--color-muted-soft)] tabular-nums">{whole(total)} rows</span> : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canDelete && picked.size ? (
            <button type="button" onClick={() => setConfirm([...picked].map((k) => JSON.parse(k) as RowKey))} className="rounded-lg px-2.5 py-1.5 text-[13px] hover:bg-[color:var(--color-raised)]" style={{ color: "var(--color-negative)" }}>
              Delete {picked.size}
            </button>
          ) : null}
          <Button type="button" onClick={() => setFiltering((f) => !f)} aria-expanded={filtering}>
            {filter ? "Filter on" : "Filter"}
          </Button>
          {table.rights.insert ? (
            <Button type="button" disabled={!writable} onClick={() => setPanel({ kind: "insert" })} title={writable ? undefined : "Turn off Read only to add a row."}>
              New row
            </Button>
          ) : null}
          <span id="db-read-only" className="pl-1 text-[12.5px] text-[color:var(--color-muted)]">
            Read only
          </span>
          <Toggle id="db-read-only-switch" labelledBy="db-read-only" on={readOnly || !data.writes.ready} disabled={!data.writes.ready} onChange={(v) => setReadOnly(v)} />
        </div>
      </div>
      {!data.writes.ready && data.writes.note ? <p className="-mt-1 px-4 pb-3 text-[12px] text-[color:var(--color-muted)]">{data.writes.note}</p> : null}
      {filtering ? (
        <FilterBar
          table={table}
          value={filter}
          onApply={(f) => {
            setFilter(f);
            setPage(0);
            setPicked(new Set());
          }}
        />
      ) : null}
      <div className="border-t" style={{ borderColor: "var(--color-rule-subtle)" }}>
        {rows.error && !answer ? (
          <p role="alert" className="p-4 text-[13px] text-[color:var(--color-ink)]">
            {rows.error}
          </p>
        ) : !answer ? (
          <p className="p-4 text-[13px] text-[color:var(--color-muted)]">Loading…</p>
        ) : answer.rows.length === 0 ? (
          <p className="p-4 text-[13px] text-[color:var(--color-muted)]">{filter ? "No rows match." : "No rows yet."}</p>
        ) : (
          <RowsGrid
            columns={visible}
            rows={cells}
            sort={answer.sort}
            desc={answer.desc}
            onSort={(c) => {
              setSort({ column: c, desc: answer.sort === c ? !answer.desc : false });
              setPage(0);
            }}
            picked={canDelete ? picked : null}
            onPick={(k, on) =>
              setPicked((s) => {
                const n = new Set(s);
                if (on) n.add(k);
                else n.delete(k);
                return n;
              })
            }
            onPickAll={(on) => setPicked(on ? new Set(answer.rows.filter((r) => r.key).map((r) => JSON.stringify(r.key))) : new Set())}
            onOpen={(r) => r.key && setPanel({ kind: "edit", key: r.key })}
            onReveal={reveal}
            onFull={openFull}
          />
        )}
      </div>
      <div className="flex items-center justify-between gap-3 border-t px-4 py-2.5" style={{ borderColor: "var(--color-rule-subtle)" }}>
        <span role="status" aria-live="polite" className="min-w-0 truncate text-[12px] text-[color:var(--color-muted)]">
          {notice ?? (answer && answer.rows.length ? `${whole(from + 1)} to ${whole(from + answer.rows.length)}${total !== null ? ` of ${whole(total)}` : ""}` : "")}
        </span>
        <div className="flex shrink-0 gap-2">
          <Button type="button" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
            Previous
          </Button>
          <Button type="button" disabled={!answer || answer.rows.length < 50 || (total !== null && from + 50 >= total)} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      </div>

      {panel ? (
        <RowPanel
          table={table}
          mode={panel}
          readOnly={!writable}
          onClose={() => setPanel(null)}
          onSaved={(n) => {
            setPanel(null);
            setNotice(n);
            rows.reload();
          }}
          onDelete={(k) => setConfirm([k])}
        />
      ) : null}
      {confirm ? <ConfirmDelete table={table.name} keys={confirm} pending={pending} onCancel={() => setConfirm(null)} onDelete={() => runDelete(confirm)} /> : null}
      {full ? <FullView title={full.title} text={full.text} onClose={() => setFull(null)} /> : null}
    </div>
  );
}

function FilterBar({ table, value, onApply }: { table: SchemaTable; value: { column: string; op: FilterOp; value: string } | null; onApply: (f: { column: string; op: FilterOp; value: string } | null) => void }) {
  const columns = table.columns.filter((c) => !c.hidden);
  const [column, setColumn] = useState(value?.column ?? columns[0]?.name ?? "");
  const col = columns.find((c) => c.name === column) ?? columns[0];
  const ops = col ? opsFor(col) : [];
  const [op, setOp] = useState<FilterOp>(value?.op ?? ops[0] ?? "eq");
  const [text, setText] = useState(value?.value ?? "");
  const theOp = ops.includes(op) ? op : (ops[0] ?? "eq");
  const needsValue = theOp !== "null" && theOp !== "notnull";
  return (
    <form
      className="flex flex-wrap items-center gap-2 px-4 pb-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (col) onApply({ column: col.name, op: theOp, value: needsValue ? text : "" });
      }}
    >
      <select aria-label="Column" value={col?.name ?? ""} onChange={(e) => setColumn(e.target.value)} className={`${fieldClass} w-auto font-mono`} style={fieldStyle}>
        {columns.map((c) => (
          <option key={c.name} value={c.name}>
            {c.name}
          </option>
        ))}
      </select>
      <select aria-label="Operator" value={theOp} onChange={(e) => setOp(e.target.value as FilterOp)} className={`${fieldClass} w-auto`} style={fieldStyle}>
        {ops.map((o) => (
          <option key={o} value={o}>
            {OP_LABEL[o]}
          </option>
        ))}
      </select>
      {needsValue ? <input aria-label="Value" value={text} onChange={(e) => setText(e.target.value)} className={`${fieldClass} w-[min(260px,100%)] font-mono`} style={fieldStyle} placeholder={col?.kind === "timestamp" ? "2026-12-04" : "Value"} /> : null}
      <Button type="submit">Apply</Button>
      {value ? (
        <Button type="button" onClick={() => onApply(null)}>
          Clear
        </Button>
      ) : null}
    </form>
  );
}
