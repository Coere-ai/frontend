import "server-only";

import { supabase } from "@/lib/supabase";

import { failed, isMissing } from "./growth";
import { readCounts, toAccessRows, toApplicationRows, toContactRows, type AccessRow, type ApplicationRow, type ContactRow } from "./requests-rows";

/**
 * The readers behind the Requests tabs, /admin/inbox, /admin/access and
 * /admin/hiring (docs/admin.md, Requests): the newest 500 rows of each with
 * the counts by status. The tables are server only; these run behind
 * adminRoute, which checks the admin session first. Before the migration
 * runs each answers needsMigration.
 */

const NEWEST = 500;

type Counts = Record<string, number>;

export interface InboxPayload {
  rows: ContactRow[];
  counts: Counts;
  needsMigration: boolean;
}

export interface AccessPayload {
  rows: AccessRow[];
  counts: Counts;
  needsMigration: boolean;
}

export interface HiringPayload {
  rows: ApplicationRow[];
  /** "role:status" to how many. */
  counts: Counts;
  needsMigration: boolean;
}

async function counts(part: "contact" | "access" | "hiring"): Promise<Counts> {
  const { data, error } = await supabase().rpc("admin_request_counts");
  if (error) throw failed("admin_request_counts", error);
  return readCounts(data)[part];
}

export async function loadInbox(): Promise<InboxPayload> {
  const { data, error } = await supabase()
    .from("contact_requests")
    .select("id, created_at, name, email, company, topic, message, status, read_at, replied_at")
    .order("created_at", { ascending: false })
    .limit(NEWEST);
  if (isMissing(error)) return { rows: [], counts: {}, needsMigration: true };
  if (error) throw failed("contact_requests", error);
  return { rows: toContactRows(data), counts: await counts("contact"), needsMigration: false };
}

export async function loadAccess(): Promise<AccessPayload> {
  const { data, error } = await supabase()
    .from("access_requests")
    .select("id, created_at, name, email, company, use_case, status, decided_at, decided_by, emailed_at, invite_id")
    .order("created_at", { ascending: false })
    .limit(NEWEST);
  if (isMissing(error)) return { rows: [], counts: {}, needsMigration: true };
  if (error) throw failed("access_requests", error);
  const ids = [...new Set((data ?? []).map((r) => r.invite_id).filter((v): v is number => typeof v === "number"))];
  let invites: Record<string, unknown>[] = [];
  if (ids.length) {
    const read = await supabase().from("growth_invites").select("id, expires_at, revoked_at, uses, max_uses").in("id", ids);
    if (read.error) throw failed("growth_invites", read.error);
    invites = read.data ?? [];
  }
  return { rows: toAccessRows(data, invites), counts: await counts("access"), needsMigration: false };
}

export async function loadHiring(): Promise<HiringPayload> {
  const { data, error } = await supabase()
    .from("job_applications")
    .select("id, created_at, role, name, email, link, why, status, notes, resume_type, resume_bytes, delete_after")
    .order("created_at", { ascending: false })
    .limit(NEWEST);
  if (isMissing(error)) return { rows: [], counts: {}, needsMigration: true };
  if (error) throw failed("job_applications", error);
  return { rows: toApplicationRows(data), counts: await counts("hiring"), needsMigration: false };
}
