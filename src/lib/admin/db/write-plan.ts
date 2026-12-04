import { browserColumns, rightsOf } from "./policy";
import type { DbSchema, DbTable, RowKey } from "./types";
import { coerce, keyValue } from "./values";

/**
 * Checks one write from the table browser against the schema and turns it
 * into a plan the server runs with supabase-js query builders. Nothing the
 * page sends is trusted: the table must be one PostgREST lists, every
 * column one of that table's, never hidden, never an email and never part
 * of the key, every value valid for its type, and every row named by its
 * whole primary key and nothing else. Pure and tested.
 */

export type WritePlan =
  | { ok: true; op: "update"; table: string; match: RowKey; changes: Record<string, unknown> }
  | { ok: true; op: "insert"; table: string; values: Record<string, unknown> }
  | { ok: true; op: "delete"; table: string; matches: RowKey[] }
  | { ok: false; error: string };

/** The most rows one delete may name. */
export const MAX_DELETE = 50;

const NAME = /^[a-z_][a-z0-9_]{0,62}$/;

export const UNKNOWN_TABLE = "That table is not in the schema.";

const fail = (error: string): WritePlan => ({ ok: false, error });

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The table named by `name`, only when PostgREST lists it. */
export function findTable(schema: DbSchema, name: unknown): DbTable | null {
  if (typeof name !== "string" || !NAME.test(name)) return null;
  return schema.tables.find((t) => t.name === name) ?? null;
}

/** The row's whole primary key, every value checked against its column; null when anything is missing, extra or wrong. */
export function matchOf(t: DbTable, key: unknown): RowKey | null {
  if (!isRecord(key) || t.pk.length === 0) return null;
  const names = Object.keys(key);
  if (names.length !== t.pk.length || !t.pk.every((k) => names.includes(k))) return null;
  const out: RowKey = {};
  for (const k of t.pk) {
    const col = t.columns.find((c) => c.name === k)!;
    const v = keyValue(col, key[k]);
    if (!v.ok) return null;
    out[k] = v.value;
  }
  return out;
}

/** Checks the column values of an update or insert. `forInsert` allows key columns. */
function valuesOf(t: DbTable, raw: unknown, forInsert: boolean): { ok: true; values: Record<string, unknown> } | { ok: false; error: string } {
  if (!isRecord(raw)) return { ok: false, error: "Nothing to save." };
  const cols = browserColumns(t);
  const entries = Object.entries(raw);
  if (entries.length === 0) return { ok: false, error: "Nothing changed." };
  if (entries.length > cols.length) return { ok: false, error: "Too many columns." };
  const values: Record<string, unknown> = {};
  for (const [name, v] of entries) {
    const c = cols.find((x) => x.name === name);
    if (!c) return { ok: false, error: `${t.name} has no column ${NAME.test(name) ? name : "by that name"}.` };
    if (c.hidden) return { ok: false, error: `${c.name} is hidden and is not changed here.` };
    if (c.email) return { ok: false, error: `${c.name} is an email and is not changed here.` };
    if (c.pk && !forInsert) return { ok: false, error: "The primary key is not changed here." };
    const r = coerce(c, v);
    if (!r.ok) return { ok: false, error: r.error };
    values[name] = r.value;
  }
  return { ok: true, values };
}

export function planUpdate(schema: DbSchema, input: unknown): WritePlan {
  if (!isRecord(input)) return fail("Nothing to save.");
  const t = findTable(schema, input.table);
  if (!t) return fail(UNKNOWN_TABLE);
  const rights = rightsOf(t);
  if (!rights.update) return fail(rights.why.update ?? "This table is read only here.");
  const match = matchOf(t, input.key);
  if (!match) return fail("A row is changed by its whole primary key.");
  const v = valuesOf(t, input.changes, false);
  if (!v.ok) return fail(v.error);
  return { ok: true, op: "update", table: t.name, match, changes: v.values };
}

export function planInsert(schema: DbSchema, input: unknown): WritePlan {
  if (!isRecord(input)) return fail("Nothing to save.");
  const t = findTable(schema, input.table);
  if (!t) return fail(UNKNOWN_TABLE);
  const rights = rightsOf(t);
  if (!rights.insert) return fail(rights.why.insert ?? "New rows are not added here.");
  const v = valuesOf(t, input.values, true);
  if (!v.ok) return fail(v.error);
  const missing = t.columns.find((c) => c.notNull && c.defaultValue === null && !(c.name in v.values));
  if (missing) return fail(`${missing.name} is required.`);
  return { ok: true, op: "insert", table: t.name, values: v.values };
}

export function planDelete(schema: DbSchema, input: unknown): WritePlan {
  if (!isRecord(input)) return fail("Nothing to delete.");
  const t = findTable(schema, input.table);
  if (!t) return fail(UNKNOWN_TABLE);
  const rights = rightsOf(t);
  if (!rights.delete) return fail(rights.why.delete ?? "Rows are not deleted here.");
  if (!Array.isArray(input.keys) || input.keys.length === 0) return fail("Pick the rows to delete.");
  if (input.keys.length > MAX_DELETE) return fail(`Delete at most ${MAX_DELETE} rows at once.`);
  const matches: RowKey[] = [];
  const seen = new Set<string>();
  for (const k of input.keys) {
    const m = matchOf(t, k);
    if (!m) return fail("A row is deleted by its whole primary key.");
    const id = JSON.stringify(t.pk.map((c) => m[c]));
    if (!seen.has(id)) matches.push(m);
    seen.add(id);
  }
  return { ok: true, op: "delete", table: t.name, matches };
}

/** A row's key as the log and the confirm dialog write it: `id = 42`, or `user_id = …, day = 2026-12-04`. */
export function keyText(key: RowKey): string {
  return Object.entries(key)
    .map(([k, v]) => `${k} = ${String(v)}`)
    .join(", ");
}

/**
 * The security log's line for one write: the table, the row's key and the
 * names of the columns, never a value. Key values are never hidden columns
 * (a table whose key is hidden is read only), so they are safe to log.
 */
export function logReason(op: "update" | "insert" | "delete", table: string, key: RowKey | null, columns: string[]): string {
  const verb = op === "update" ? "Updated" : op === "insert" ? "Inserted" : "Deleted";
  const where = key ? ` ${keyText(key)}` : "";
  const cols = columns.length ? `: ${columns.join(", ")}` : "";
  return `${verb} public.${table}${where}${cols}`.slice(0, 200);
}
