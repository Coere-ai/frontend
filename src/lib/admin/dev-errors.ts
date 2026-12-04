import "server-only";

import { supabase } from "@/lib/supabase";

import { EMPTY_DEV, toDevPayload, type DevPayload } from "./dev-rows";
import { failed, isMissing } from "./growth";

/**
 * The reader behind /admin/dev (docs/admin.md, Dev): one admin_dev_errors
 * call for the tiles, the newest 200 groups with their details and the
 * newest 500 events. The tables are server only; this runs behind
 * adminRoute, which checks the admin session first. Before migration
 * 20261212000000_dev_round runs it answers needsMigration.
 */
export async function loadDevErrors(): Promise<DevPayload> {
  const { data, error } = await supabase().rpc("admin_dev_errors", { p_groups: 200, p_events: 500 });
  if (isMissing(error)) return { ...EMPTY_DEV, needsMigration: true };
  if (error) throw failed("admin_dev_errors", error);
  return toDevPayload(data);
}
