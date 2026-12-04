/**
 * Whether the account is a developer account (docs/accounts.md 8.3,
 * docs/admin.md): profiles.developer, from migration
 * 20261212000000_dev_round, which only the admin panel sets. The extension
 * shows its developer views (AI cost, the speed benchmark, the token and
 * time figures) only while it is true. Read apart from the rest of
 * GET /api/v1/account, so a database without the column (42703), or any
 * failed read, answers false and never fails the account: a null account
 * signs the extension out.
 */

/** The one supabase-js chain this reads, narrowed so a test can stand in for it. */
export interface DeveloperDb {
  from(table: "profiles"): {
    select(columns: "developer"): {
      eq(column: "id", value: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> };
    };
  };
}

export async function readDeveloper(db: DeveloperDb, userId: string): Promise<boolean> {
  try {
    const { data, error } = await db.from("profiles").select("developer").eq("id", userId).maybeSingle();
    if (error || typeof data !== "object" || data === null) return false;
    return (data as { developer?: unknown }).developer === true;
  } catch {
    return false;
  }
}
