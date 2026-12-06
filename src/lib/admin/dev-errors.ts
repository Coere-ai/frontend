import "server-only";

import { avatarsFor } from "@/lib/account/avatar-read";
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
  const payload = toDevPayload(data);
  const avatars = await avatarsFor([...payload.groups.flatMap((g) => [...g.accounts.map((a) => a.id), ...g.recent.map((r) => r.userId)]), ...payload.events.map((e) => e.userId)]);
  const pic = (id: string | null) => (id ? (avatars.get(id) ?? null) : null);
  return {
    ...payload,
    groups: payload.groups.map((g) => ({ ...g, accounts: g.accounts.map((a) => ({ ...a, avatarUrl: pic(a.id) })), recent: g.recent.map((r) => ({ ...r, avatarUrl: pic(r.userId) })) })),
    events: payload.events.map((e) => ({ ...e, avatarUrl: pic(e.userId) })),
  };
}
