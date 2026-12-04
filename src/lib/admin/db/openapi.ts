import type { ColumnKind, DbColumn, DbRelation, DbSchema, DbTable } from "./types";

/**
 * Reads the schema out of PostgREST's OpenAPI description, the document
 * `GET /rest/v1/` answers to the server key. No SQL: PostgREST already
 * lists every table and view it exposes as a definition, each column with
 * its Postgres type (`format`), whether it may be null (`required`), its
 * default, its enum values, and two notes in its description that PostgREST
 * writes itself: `<pk/>` for a primary key column and
 * `<fk table='t' column='c'/>` for a foreign key. Pure and tested.
 */

interface OpenApiProperty {
  format?: unknown;
  type?: unknown;
  description?: unknown;
  default?: unknown;
  enum?: unknown;
  items?: unknown;
}

interface OpenApiDefinition {
  description?: unknown;
  required?: unknown;
  properties?: Record<string, OpenApiProperty>;
}

/** A name PostgREST would print for a plain table or column. Anything else is skipped. */
const NAME = /^[a-z_][a-z0-9_]{0,62}$/;

const FK = /<fk table='([^']+)' column='([^']+)'\/>/g;

/** Postgres's long type names as Supabase's table editor writes them. */
const SHORT: Record<string, string> = {
  "timestamp with time zone": "timestamptz",
  "timestamp without time zone": "timestamp",
  "time with time zone": "timetz",
  "time without time zone": "time",
  bigint: "int8",
  integer: "int4",
  smallint: "int2",
  boolean: "bool",
  "double precision": "float8",
  real: "float4",
  "character varying": "varchar",
  character: "bpchar",
};

export function shortType(type: string): string {
  const array = type.endsWith("[]");
  const base = array ? type.slice(0, -2) : type;
  const plain = base.includes(".") ? base.slice(base.lastIndexOf(".") + 1) : base;
  const short = SHORT[plain] ?? plain.replace(/\(.*\)$/, "");
  return array ? `${short}[]` : short;
}

/** How a column is shown and edited, from its type. */
export function kindOf(type: string, enumValues: string[] | null): ColumnKind {
  if (type.endsWith("[]")) return "array";
  if (enumValues && enumValues.length) return "enum";
  const t = type.replace(/\(.*\)$/, "");
  if (t === "uuid") return "uuid";
  if (t === "smallint" || t === "integer" || t === "bigint") return "integer";
  if (t === "numeric" || t === "real" || t === "double precision" || t === "decimal") return "number";
  if (t === "boolean") return "boolean";
  if (t.startsWith("timestamp")) return "timestamp";
  if (t === "date") return "date";
  if (t.startsWith("time")) return "time";
  if (t === "json" || t === "jsonb") return "json";
  if (t === "inet" || t === "cidr" || t === "macaddr") return "network";
  if (t === "bytea") return "bytes";
  if (t === "text" || t === "character varying" || t === "character" || t === "citext" || t === "name") return "text";
  return "other";
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** The person written part of a description, before PostgREST's own "Note:". */
function commentOf(description: string | null): string | null {
  if (!description) return null;
  const at = description.indexOf("Note:");
  const text = (at >= 0 ? description.slice(0, at) : description).trim();
  return text || null;
}

function parseColumn(name: string, p: OpenApiProperty, required: Set<string>): { column: DbColumn; fks: { table: string; column: string }[] } {
  const description = str(p.description);
  const type = str(p.format) ?? (p.type === "array" ? "text[]" : str(p.type) ?? "unknown");
  const enumValues = Array.isArray(p.enum) ? p.enum.filter((x): x is string => typeof x === "string") : null;
  const fks = description ? [...description.matchAll(FK)].map((m) => ({ table: m[1]!, column: m[2]! })).filter((f) => NAME.test(f.table) && NAME.test(f.column)) : [];
  const def = p.default === undefined || p.default === null ? null : typeof p.default === "string" ? p.default : JSON.stringify(p.default);
  return {
    column: {
      name,
      type,
      short: shortType(type),
      kind: kindOf(type, enumValues),
      notNull: required.has(name),
      defaultValue: def,
      enumValues: enumValues && enumValues.length ? enumValues : null,
      pk: !!description && description.includes("<pk/>"),
      fk: fks[0] ?? null,
      comment: commentOf(description),
    },
    fks,
  };
}

/** Every table and view in the document, sorted by name, with every foreign key between them. */
export function parseOpenApi(doc: unknown): DbSchema {
  const defs = (doc && typeof doc === "object" ? (doc as { definitions?: unknown }).definitions : null) ?? null;
  if (!defs || typeof defs !== "object") throw new Error("The API description has no definitions.");
  const paths = ((doc as { paths?: unknown }).paths ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const tables: DbTable[] = [];
  const relations: DbRelation[] = [];
  for (const [name, raw] of Object.entries(defs as Record<string, OpenApiDefinition>)) {
    if (!NAME.test(name) || !raw || typeof raw !== "object" || !raw.properties) continue;
    const required = new Set(Array.isArray(raw.required) ? raw.required.filter((x): x is string => typeof x === "string") : []);
    const columns: DbColumn[] = [];
    for (const [col, p] of Object.entries(raw.properties)) {
      if (!NAME.test(col) || !p || typeof p !== "object") continue;
      const { column, fks } = parseColumn(col, p, required);
      columns.push(column);
      for (const f of fks) relations.push({ from: name, fromColumn: col, to: f.table, toColumn: f.column });
    }
    // A view with no way to write has no POST, PATCH or DELETE under its path.
    const ops = paths[`/${name}`] ?? {};
    const writable = "post" in ops || "patch" in ops || "delete" in ops;
    tables.push({ name, comment: commentOf(str(raw.description)), columns, pk: columns.filter((c) => c.pk).map((c) => c.name), isTable: writable });
  }
  tables.sort((a, b) => a.name.localeCompare(b.name));
  const known = new Set(tables.map((t) => t.name));
  return { tables, relations: relations.filter((r) => known.has(r.to)) };
}
