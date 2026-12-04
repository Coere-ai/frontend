/**
 * Which accounts are developer accounts (profiles.developer, migration
 * 20261212000000_dev_round), read apart from the rest of a page so the
 * Users list and an account's page still load on a database from before
 * that migration: the column is missing (42703) and the answer is null,
 * which the pages read as "not yet". Any other failed read throws, as the
 * pages' other reads do.
 */

/** The one supabase-js chain this reads, narrowed so a test can stand in for it. */
export interface DevelopersDb {
  from(table: "profiles"): {
    select(columns: "id"): {
      eq(column: "developer", value: true): {
        in(column: "id", values: string[]): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
      };
    };
  };
}

/** The ids among `ids` that are developer accounts, or null before the migration. */
export async function readDevelopers(db: DevelopersDb, ids: readonly string[]): Promise<Set<string> | null> {
  if (ids.length === 0) return new Set();
  const { data, error } = await db.from("profiles").select("id").eq("developer", true).in("id", [...ids]);
  if (error?.code === "42703") return null;
  if (error) throw new Error(`developers read failed: ${error.code ?? "failed"}`);
  const rows = Array.isArray(data) ? (data as { id?: unknown }[]) : [];
  return new Set(rows.flatMap((r) => (typeof r.id === "string" ? [r.id] : [])));
}
