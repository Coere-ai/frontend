import type { AdminResult } from "@/lib/admin/action";

import { findTable, keyText, logReason, planDelete, planInsert, planUpdate, type WritePlan } from "./write-plan";
import type { DbSchema, RowKey } from "./types";

/**
 * Runs a planned write. The database and the security log are handed in,
 * so the tests drive every path without either. The order is fixed: plan
 * (refuse anything unknown), log, then write. A write whose log row was not
 * stored does not run, so no row changes here without a trace; a write that
 * fails after its log row still shows in the log as tried.
 */

export type RowKind = "admin_row_updated" | "admin_row_inserted" | "admin_row_deleted";

export interface WriteDeps {
  schema(): Promise<DbSchema>;
  /** Writes one security event; true once it is stored. */
  log(kind: RowKind, reason: string): Promise<boolean>;
  /** Updates the rows matching every key column; answers how many changed. */
  update(table: string, match: RowKey, changes: Record<string, unknown>): Promise<number>;
  /** Inserts one row; answers its primary key. */
  insert(table: string, values: Record<string, unknown>, pk: string[]): Promise<RowKey | null>;
  /** Deletes the rows matching every key column; answers how many went. */
  remove(table: string, match: RowKey): Promise<number>;
}

export const NOT_LOGGED = "The security log did not take this change, so nothing was written. Run migration file 15 again, then try.";

const refused = (error: string): AdminResult => ({ ok: false, error });

async function run(deps: WriteDeps, plan: WritePlan): Promise<AdminResult> {
  if (!plan.ok) return refused(plan.error);
  if (plan.op === "update") {
    if (!(await deps.log("admin_row_updated", logReason("update", plan.table, plan.match, Object.keys(plan.changes))))) return refused(NOT_LOGGED);
    const n = await deps.update(plan.table, plan.match, plan.changes);
    return n === 1 ? { ok: true, notice: `Saved ${keyText(plan.match)}.` } : refused("That row is gone. Reload and try again.");
  }
  if (plan.op === "insert") {
    const schema = await deps.schema();
    const pk = findTable(schema, plan.table)?.pk ?? [];
    const given = pk.every((k) => k in plan.values) ? Object.fromEntries(pk.map((k) => [k, plan.values[k] as RowKey[string]])) : null;
    if (!(await deps.log("admin_row_inserted", logReason("insert", plan.table, given, Object.keys(plan.values))))) return refused(NOT_LOGGED);
    const key = await deps.insert(plan.table, plan.values, pk);
    return { ok: true, notice: key ? `Added ${keyText(key)}.` : "Added the row." };
  }
  let gone = 0;
  for (const match of plan.matches) {
    if (!(await deps.log("admin_row_deleted", logReason("delete", plan.table, match, [])))) {
      return gone ? { ok: true, notice: `Deleted ${gone} of ${plan.matches.length}. ${NOT_LOGGED}` } : refused(NOT_LOGGED);
    }
    gone += await deps.remove(plan.table, match);
  }
  if (gone === 0) return refused("Those rows are gone. Reload and try again.");
  return { ok: true, notice: gone === 1 ? "Deleted 1 row." : `Deleted ${gone} rows.` };
}

export async function runUpdate(deps: WriteDeps, input: unknown): Promise<AdminResult> {
  return run(deps, planUpdate(await deps.schema(), input));
}

export async function runInsert(deps: WriteDeps, input: unknown): Promise<AdminResult> {
  return run(deps, planInsert(await deps.schema(), input));
}

export async function runDelete(deps: WriteDeps, input: unknown): Promise<AdminResult> {
  return run(deps, planDelete(await deps.schema(), input));
}
