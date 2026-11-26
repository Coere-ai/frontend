import "server-only";

import { supabase } from "@/lib/supabase";

import { accountBody, monthKey, type AccountRows } from "./account-body";
import type { DeviceAccount } from "./device-auth";
import { readShareUsage, type ShareUsageDb } from "./share-usage";

/**
 * Reads everything `GET /api/v1/account` answers, with the secret key and
 * every query scoped to the calling account's own id. The limits come from
 * device_auth, already resolved, so the answer matches what the gate checks.
 * Null only when the reads worked and the device or profile is gone (revoked
 * or deleted since the gate); a failed read throws. shareUsage, the usage
 * statistics choice, is read on its own and is true on any failure, so a
 * database from before migration 20261126100000_activity answers as before.
 */
export async function readAccount(a: DeviceAccount): Promise<(ReturnType<typeof accountBody> & { shareUsage: boolean }) | null> {
  const db = supabase();
  const month = monthKey();
  const [profile, plan, usage, memory, device, member, totals, settings, shareUsage] = await Promise.all([
    db.from("profiles").select("id, email, username, created_at, memory_sync, include_sensitive").eq("id", a.userId).maybeSingle(),
    db.from("plans").select("id, name, storage_limit_bytes").eq("id", a.planId).maybeSingle(),
    db.from("usage_monthly").select("requests, input_tokens, output_tokens, cost_micros").eq("user_id", a.userId).eq("month", month).maybeSingle(),
    db.from("memory_files").select("uploaded_at, bytes, digest").eq("user_id", a.userId).maybeSingle(),
    db.from("devices").select("id, name").eq("id", a.deviceId).eq("user_id", a.userId).maybeSingle(),
    db.from("org_members").select("role, organizations(id, name)").eq("user_id", a.userId).maybeSingle(),
    db.from("user_totals").select("tokens_saved, input_tokens, output_tokens, cost_micros, memories, chats").eq("user_id", a.userId).maybeSingle(),
    db.from("user_settings").select("version").eq("user_id", a.userId).maybeSingle(),
    readShareUsage(db as unknown as ShareUsageDb, a.userId),
  ]);
  // supabase-js reports a failed query in its result rather than throwing.
  // A failed read must not look like a missing row: null below means signed
  // out, and the extension forgets its account on that.
  const failed = [profile, plan, usage, memory, device, member, totals, settings].find((r) => r.error);
  if (failed) throw new Error(`readAccount: ${failed.error?.code ?? "failed"}`);
  if (!profile.data || !device.data) return null;
  const orgRow = member.data as { role: string; organizations: { id: string; name: string } | { id: string; name: string }[] | null } | null;
  const org = Array.isArray(orgRow?.organizations) ? orgRow?.organizations[0] : orgRow?.organizations;
  const rows: AccountRows = {
    month,
    profile: profile.data as AccountRows["profile"],
    plan: plan.data as AccountRows["plan"],
    limits: { monthlyMicros: a.monthlyLimitMicros, lifetimeMicros: a.lifetimeLimitMicros },
    usage: usage.data as AccountRows["usage"],
    memory: memory.data as AccountRows["memory"],
    device: device.data as AccountRows["device"],
    org: org && orgRow ? { id: org.id, name: org.name, role: orgRow.role } : null,
    totals: totals.data as AccountRows["totals"],
    settingsVersion: (settings.data as { version: number | string } | null)?.version ?? null,
  };
  return { ...accountBody(rows), shareUsage };
}
