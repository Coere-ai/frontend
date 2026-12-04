import { browserColumns, maskEmail } from "./policy";
import type { BrowserColumn, BrowserRow, Cell, DbTable, FilterOp, RowKey, RowsQuery } from "./types";
import { coerce } from "./values";

/**
 * The table browser's reads, checked and shaped. A query names a table,
 * a page, a sort and at most one filter; each column must be one the table
 * shows, and a hidden column is never sorted or filtered on, so it cannot
 * be guessed by asking. Rows come back with hidden columns absent (they
 * were never selected), emails masked, and long text and JSON cut to a
 * preview. Pure and tested.
 */

export const PAGE_SIZE = 50;
/** Text longer than this goes to the grid as a preview; the full view reads the row whole. */
export const CUT_AT = 600;
const PREVIEW = 240;
/** The deepest page a query may ask for, so an offset never scans the whole table. */
export const MAX_PAGE = 20_000;

const OPS: readonly FilterOp[] = ["eq", "neq", "gt", "gte", "lt", "lte", "contains", "starts", "null", "notnull"];
const TEXTY = new Set(["text", "enum", "network", "other"]);
const ORDERED = new Set(["text", "uuid", "integer", "number", "timestamp", "date", "time", "enum", "network", "boolean"]);

/** The operators a column takes: text can be searched, lists and JSON only tested for empty. */
export function opsFor(c: Pick<BrowserColumn, "kind" | "email">): FilterOp[] {
  if (c.kind === "json" || c.kind === "array" || c.kind === "bytes") return ["null", "notnull"];
  const base: FilterOp[] = c.kind === "boolean" || c.kind === "uuid" ? ["eq", "neq"] : ["eq", "neq", "gt", "gte", "lt", "lte"];
  return [...base, ...(TEXTY.has(c.kind) || c.email ? (["contains", "starts"] as FilterOp[]) : []), "null", "notnull"];
}

/** The column a table sorts by when none is picked: newest first where it has a creation time, else its key. */
export function defaultSort(t: DbTable): { sort: string | null; desc: boolean } {
  const cols = browserColumns(t).filter((c) => !c.hidden);
  const created = cols.find((c) => c.name === "created_at" && c.kind === "timestamp");
  if (created) return { sort: created.name, desc: true };
  const first = t.pk.find((k) => cols.some((c) => c.name === k));
  return { sort: first ?? cols.find((c) => ORDERED.has(c.kind))?.name ?? null, desc: false };
}

export type ParsedQuery = { ok: true; query: RowsQuery } | { ok: false; error: string };

/** Reads `?page=&sort=&dir=&col=&op=&val=` for one table, refusing anything the table does not show. */
export function parseRowsQuery(t: DbTable, p: URLSearchParams): ParsedQuery {
  const cols = browserColumns(t);
  const visible = (name: string | null) => (name ? cols.find((c) => c.name === name && !c.hidden) ?? null : null);
  const page = Math.floor(Number(p.get("page") ?? "0"));
  if (!Number.isFinite(page) || page < 0 || page > MAX_PAGE) return { ok: false, error: "That page is out of range." };
  let sort = p.get("sort");
  let desc = p.get("dir") === "desc";
  if (sort) {
    const c = visible(sort);
    if (!c || !ORDERED.has(c.kind)) return { ok: false, error: "That column cannot be sorted on." };
  } else ({ sort, desc } = defaultSort(t));
  let filter: RowsQuery["filter"] = null;
  const col = p.get("col");
  if (col) {
    const c = visible(col);
    const op = p.get("op") as FilterOp | null;
    if (!c || !op || !OPS.includes(op) || !opsFor(c).includes(op)) return { ok: false, error: "That filter does not fit the column." };
    const value = (p.get("val") ?? "").slice(0, 500);
    if (op !== "null" && op !== "notnull" && op !== "contains" && op !== "starts") {
      const v = coerce({ ...c, notNull: true }, c.kind === "boolean" ? value.trim().toLowerCase() : value);
      if (!v.ok) return { ok: false, error: v.error };
    }
    if ((op === "contains" || op === "starts") && !value.trim()) return { ok: false, error: "Type something to search for." };
    filter = { column: c.name, op, value };
  }
  return { ok: true, query: { table: t.name, page, sort, desc, filter } };
}

/** The select list: every column the table shows. Hidden columns are never read. */
export function selectList(t: DbTable): string {
  return browserColumns(t)
    .filter((c) => !c.hidden)
    .map((c) => c.name)
    .join(",");
}

/** `%` and `_` typed into a search match themselves, not any text. */
export function likeEscape(s: string): string {
  return s.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function cut(text: string): Cell {
  return text.length > CUT_AT ? { $cut: true, text: text.slice(0, PREVIEW), length: text.length } : text;
}

/**
 * One row as the page gets it. `whole` keeps every value whole (the full
 * view and the edit panel); `reveal` names the one email column shown
 * plainly, for the click that reveals it.
 */
export function shapeRow(t: DbTable, raw: Record<string, unknown>, o: { whole?: boolean; reveal?: string | null } = {}): BrowserRow {
  const cells: Record<string, Cell> = {};
  for (const c of browserColumns(t)) {
    if (c.hidden || !(c.name in raw)) continue;
    const v = raw[c.name];
    if (v === null || v === undefined) cells[c.name] = null;
    else if (c.email && typeof v === "string") cells[c.name] = o.reveal === c.name ? v : { $masked: "email", text: maskEmail(v) };
    else if (typeof v === "string") cells[c.name] = o.whole ? v : cut(v);
    else if (typeof v === "object") {
      const text = JSON.stringify(v);
      cells[c.name] = !o.whole && text.length > CUT_AT ? { $cut: true, text: text.slice(0, PREVIEW), length: text.length } : (v as Cell);
    } else cells[c.name] = v as Cell;
  }
  let key: RowKey | null = null;
  if (t.pk.length && t.pk.every((k) => typeof raw[k] === "string" || typeof raw[k] === "number" || typeof raw[k] === "boolean")) {
    key = Object.fromEntries(t.pk.map((k) => [k, raw[k] as string | number | boolean]));
  }
  // A key in a hidden or email column never goes to the page; such a table is read only anyway.
  const cols = browserColumns(t);
  if (key && t.pk.some((k) => cols.find((c) => c.name === k)?.hidden || cols.find((c) => c.name === k)?.email)) key = null;
  return { key, cells };
}
