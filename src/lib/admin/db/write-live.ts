import "server-only";

import { headers } from "next/headers";

import { check } from "@/lib/admin/action";
import { logSecurityEvent } from "@/lib/security/events";
import { supabase } from "@/lib/supabase";

import { readSchema } from "./schema-read";
import type { RowKey } from "./types";
import type { WriteDeps } from "./write-run";

/**
 * The table browser's writes against the real database: supabase-js query
 * builders with the server key, the table and columns taken from a checked
 * plan, every value passed as a value, and each row matched with one `eq`
 * per primary key column, so no SQL is ever built from what the page sent.
 */

export function liveWriteDeps(): WriteDeps {
  return {
    schema: readSchema,
    log: async (kind, reason) => logSecurityEvent(kind, { headers: await headers(), route: "/admin/database", reason }),
    update: async (table, match, changes) => {
      let q = supabase().from(table).update(changes, { count: "exact" });
      for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
      const { error, count } = await q;
      check(error, `${table} update`);
      return count ?? 0;
    },
    insert: async (table, values, pk) => {
      const { data, error } = await supabase().from(table).insert(values).select(pk.join(",") || "*").single();
      check(error, `${table} insert`);
      const row = (data ?? {}) as unknown as Record<string, unknown>;
      return pk.length ? (Object.fromEntries(pk.map((k) => [k, row[k] as RowKey[string]])) as RowKey) : null;
    },
    remove: async (table, match) => {
      let q = supabase().from(table).delete({ count: "exact" });
      for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
      const { error, count } = await q;
      check(error, `${table} delete`);
      return count ?? 0;
    },
  };
}
