import "server-only";

import { supabase } from "@/lib/supabase";

import { failed, isMissing, type GrowthDb } from "./growth";
import { INVITE_SITE, toInviteRows, type InviteRow } from "./invite-rows";

/**
 * /admin/custom's list (docs/accounts.md 17): every invite with its status,
 * opens and who used it, from admin_growth_invites. The codes are admin
 * readable, so a link can be copied again; they never reach a log.
 */

export interface InvitesPayload {
  invites: InviteRow[];
  site: string;
  needsMigration: boolean;
}

export async function loadInvites(db: GrowthDb = supabase()): Promise<InvitesPayload> {
  const { data, error } = await db.rpc("admin_growth_invites");
  if (isMissing(error)) return { invites: [], site: INVITE_SITE, needsMigration: true };
  if (error) throw failed("admin_growth_invites", error);
  return { invites: toInviteRows(data as Record<string, unknown>[]), site: INVITE_SITE, needsMigration: false };
}
