"use server";

import { adminAction, type AdminResult } from "@/lib/admin/action";
import { liveWriteDeps } from "@/lib/admin/db/write-live";
import { runDelete, runInsert, runUpdate } from "@/lib/admin/db/write-run";

/**
 * The table browser's three writes. Each checks the admin session itself,
 * counts against the admin write limit and the browser's own
 * (`admin_rows.ip`, 60 a minute), checks the table, columns, values and
 * primary key against the schema (`write-plan.ts`), writes one security
 * event per row with the table, the key and the column names, then writes.
 */

export async function updateRow(input: { table: string; key: Record<string, unknown>; changes: Record<string, unknown> }): Promise<AdminResult> {
  return adminAction("updateRow", () => runUpdate(liveWriteDeps(), input), { limit: "admin_rows.ip" });
}

export async function insertRow(input: { table: string; values: Record<string, unknown> }): Promise<AdminResult> {
  return adminAction("insertRow", () => runInsert(liveWriteDeps(), input), { limit: "admin_rows.ip" });
}

export async function deleteRows(input: { table: string; keys: Record<string, unknown>[] }): Promise<AdminResult> {
  return adminAction("deleteRows", () => runDelete(liveWriteDeps(), input), { limit: "admin_rows.ip" });
}
