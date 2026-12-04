import "server-only";

import { readTableStats } from "@/lib/admin/database";
import { supabase } from "@/lib/supabase";

import { parseOpenApi } from "./openapi";
import { browserColumns, rightsOf } from "./policy";
import type { DbSchema, SchemaPayload } from "./types";

/**
 * The schema the map draws and every write is checked against, read from
 * PostgREST's OpenAPI description (`GET <SUPABASE_URL>/rest/v1/` with the
 * server key, as supabase-js sends it) and kept for a minute per server
 * instance. No SQL: the existing admin_table_stats() adds rows, size and
 * Row Level Security, and tells a table from a view.
 */

const KEEP_MS = 60_000;

let kept: { at: number; schema: DbSchema } | null = null;

/** The security kinds a write logs; migration file 15, section D, adds them. */
export const ROW_KINDS = ["admin_row_updated", "admin_row_inserted", "admin_row_deleted"] as const;

async function fetchDescription(): Promise<unknown> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("storage not configured");
  const res = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: "application/openapi+json" },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`api description failed: ${res.status}`);
  return res.json();
}

/** The exposed tables with a table told from a view by admin_table_stats(). */
export async function readSchema(): Promise<DbSchema> {
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.schema;
  const [doc, stats] = await Promise.all([fetchDescription(), readTableStats()]);
  const parsed = parseOpenApi(doc);
  const real = new Set(stats.filter((s) => s.schema === "public").map((s) => s.name));
  const schema: DbSchema = { ...parsed, tables: parsed.tables.map((t) => ({ ...t, isTable: real.has(t.name) })) };
  kept = { at: Date.now(), schema };
  return schema;
}

/** True once the security log takes the three row kinds. */
async function writesReady(): Promise<boolean> {
  const { data, error } = await supabase().from("security_event_kinds").select("kind").in("kind", [...ROW_KINDS]);
  return !error && (data ?? []).length === ROW_KINDS.length;
}

export async function loadSchemaPayload(): Promise<SchemaPayload> {
  const [schema, stats, ready] = await Promise.all([readSchema(), readTableStats(), writesReady()]);
  const byName = new Map(stats.filter((s) => s.schema === "public").map((s) => [s.name, s]));
  return {
    tables: schema.tables.map((t) => {
      const s = byName.get(t.name);
      return {
        name: t.name,
        comment: t.comment,
        isTable: t.isTable,
        pk: t.pk,
        columns: browserColumns(t),
        rights: rightsOf(t),
        rows: s?.rows ?? null,
        bytes: s?.bytes ?? null,
        rls: s?.rls ?? null,
        policies: s?.policies ?? null,
      };
    }),
    relations: schema.relations,
    writes: ready ? { ready: true, note: null } : { ready: false, note: "Edits turn on once migration file 15 runs again." },
  };
}
