/**
 * Whether the person shares usage statistics (docs/accounts.md 6.7, 8.3):
 * profiles.share_usage, from migration 20261126100000_activity. On unless
 * they turned it off. Read apart from the rest of GET /api/v1/account, so a
 * database without the column (42703), or any failed read, answers true and
 * never fails the account: a null account signs the extension out. The
 * server holds the choice either way, since record_app_events stores
 * nothing while it is off.
 */

/** The one supabase-js chain this reads, narrowed so a test can stand in for it. */
export interface ShareUsageDb {
  from(table: "profiles"): {
    select(columns: "share_usage"): {
      eq(column: "id", value: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> };
    };
  };
}

export async function readShareUsage(db: ShareUsageDb, userId: string): Promise<boolean> {
  try {
    const { data, error } = await db.from("profiles").select("share_usage").eq("id", userId).maybeSingle();
    if (error || typeof data !== "object" || data === null) return true;
    return (data as { share_usage?: unknown }).share_usage !== false;
  } catch {
    return true;
  }
}
