/**
 * The shapes the Database page's map and table browser share with their
 * routes. Client safe: types only, no server import.
 *
 * The schema comes from PostgREST's own description of the API
 * (`openapi.ts`), so it lists exactly the tables and views the server key
 * can reach through supabase-js, which are the only ones this page could
 * read or write anyway.
 */

/** How a column is shown and edited, read from its Postgres type. */
export type ColumnKind = "text" | "uuid" | "integer" | "number" | "boolean" | "timestamp" | "date" | "time" | "json" | "array" | "enum" | "network" | "bytes" | "other";

export interface DbColumn {
  name: string;
  /** The Postgres type as PostgREST names it: "uuid", "timestamp with time zone", "public.plan". */
  type: string;
  /** A short name for the type, as Supabase writes it: int8, timestamptz, jsonb. */
  short: string;
  kind: ColumnKind;
  notNull: boolean;
  /** The column's default as Postgres writes it, or null. */
  defaultValue: string | null;
  enumValues: string[] | null;
  pk: boolean;
  /** The table and column this one points to, when it is a foreign key PostgREST knows. */
  fk: { table: string; column: string } | null;
  comment: string | null;
}

export interface DbTable {
  name: string;
  comment: string | null;
  columns: DbColumn[];
  /** The primary key's columns in order. Empty for a table without one or a view. */
  pk: string[];
  /** False for a view, which is shown and never written. */
  isTable: boolean;
}

/** One foreign key column: `from.fromColumn` points at `to.toColumn`. */
export interface DbRelation {
  from: string;
  fromColumn: string;
  to: string;
  toColumn: string;
}

export interface DbSchema {
  tables: DbTable[];
  relations: DbRelation[];
}

/** What the browser may do with a table, worked out on the server (`policy.ts`) and checked again on every write. */
export interface TableRights {
  read: boolean;
  update: boolean;
  insert: boolean;
  delete: boolean;
  /** One short line for each thing that is off, on why; null where it is allowed. */
  why: { update: string | null; insert: string | null; delete: string | null };
}

/** A column as the browser shows it: hidden means its values never leave the server. */
export interface BrowserColumn extends DbColumn {
  hidden: boolean;
  /** An email address, masked until the admin clicks it. */
  email: boolean;
}

/** One table on the map and in the browser, with the Database page's own figures. */
export interface SchemaTable {
  name: string;
  comment: string | null;
  isTable: boolean;
  pk: string[];
  columns: BrowserColumn[];
  rights: TableRights;
  /** Postgres's own estimate, from admin_table_stats(). */
  rows: number | null;
  bytes: number | null;
  rls: boolean | null;
  policies: number | null;
}

/** GET /api/admin/database/schema. */
export interface SchemaPayload {
  tables: SchemaTable[];
  relations: DbRelation[];
  /**
   * Writes need the security log to take their rows. Until migration file
   * 15's section D adds the kinds, every write is refused and this says so.
   */
  writes: { ready: boolean; note: string | null };
}

/** A primary key value: what a row is found by. */
export type KeyValue = string | number | boolean;
export type RowKey = Record<string, KeyValue>;

/** A cell as the grid gets it. Hidden columns have no cell at all. */
export type Cell =
  | null
  | string
  | number
  | boolean
  | unknown[]
  | { [k: string]: unknown }
  | { $masked: "email"; text: string }
  | { $cut: true; text: string; length: number };

export interface BrowserRow {
  /** The row's primary key, or null when the table has none (read only). */
  key: RowKey | null;
  cells: Record<string, Cell>;
}

export type FilterOp = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "contains" | "starts" | "null" | "notnull";

export interface RowsQuery {
  table: string;
  page: number;
  sort: string | null;
  desc: boolean;
  filter: { column: string; op: FilterOp; value: string } | null;
}

/** GET /api/admin/database/rows. */
export interface RowsPayload {
  table: string;
  page: number;
  pageSize: number;
  /** Null when Postgres could not say. */
  total: number | null;
  sort: string | null;
  desc: boolean;
  rows: BrowserRow[];
}

/** GET /api/admin/database/row: one row whole, for the full view and the edit panel. */
export interface RowPayload {
  table: string;
  key: RowKey;
  cells: Record<string, Cell>;
}
