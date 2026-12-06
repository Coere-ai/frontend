import "server-only";

import { avatarOf } from "@/lib/account/avatar-read";
import { supabase } from "@/lib/supabase";

import { accountBody, monthKey, type AccountRows } from "./account-body";
import type { Account } from "./device-auth";
import { readDeveloper, type DeveloperDb } from "./developer";
import { readFullReset, type FullResetDb } from "./full-reset-state";
import { readMemoryReset, type MemoryResetDb } from "./memory-reset-state";
import { readShareUsage, type ShareUsageDb } from "./share-usage";

/**
 * Reads everything `GET /api/v1/account` answers, with the secret key and
 * every query scoped to the calling account's own id. The limits come from
 * device_auth, already resolved, so the answer matches what the gate checks.
 * Null only when the reads worked and the device or profile is gone (revoked
 * or deleted since the gate); a failed read throws. A page signed in on the
 * site has no device (page-auth.ts), and its answer's device is null. shareUsage, the usage
 * statistics choice, is read on its own and is true on any failure, so a
 * database from before migration 20261126100000_activity answers as before.
 * developer, set only in the admin panel, is read the same way and is false
 * on any failure (migration 20261212000000_dev_round).
 * The monthly ceiling is read on its own too (readCeiling), and the monthly
 * limit answered is held to it. memoryResetAt, when an admin last reset the
 * account's memory (migration 16 section M), is read on its own and null on
 * any failure; the extension wipes its memory when it sees a newer one than
 * it applied. fullResetAt, when an admin last reset everything of the
 * account (migration 20261214000000_full_reset), is read the same way, on
 * its own, and null on any failure; the extension wipes its saved chats,
 * memory and first run when it sees a newer one than it applied.
 */
export async function readAccount(a: Account): Promise<(Omit<ReturnType<typeof accountBody>, "user"> & { user: ReturnType<typeof accountBody>["user"] & { avatarUrl: string | null }; shareUsage: boolean; memoryResetAt: string | null; fullResetAt: string | null; developer: boolean }) | null> {
  const db = supabase();
  const month = monthKey();
  const [profile, plan, usage, memory, device, member, totals, settings, shareUsage, developer, ceilingMicros, reset, fullReset, avatarUrl] = await Promise.all([
    db.from("profiles").select("id, email, username, created_at, memory_sync, include_sensitive").eq("id", a.userId).maybeSingle(),
    db.from("plans").select("id, name, storage_limit_bytes").eq("id", a.planId).maybeSingle(),
    db.from("usage_monthly").select("requests, input_tokens, output_tokens, cost_micros").eq("user_id", a.userId).eq("month", month).maybeSingle(),
    db.from("memory_files").select("uploaded_at, bytes, digest").eq("user_id", a.userId).maybeSingle(),
    a.deviceId === null ? Promise.resolve({ data: null, error: null }) : db.from("devices").select("id, name").eq("id", a.deviceId).eq("user_id", a.userId).maybeSingle(),
    db.from("org_members").select("role, organizations(id, name)").eq("user_id", a.userId).maybeSingle(),
    db.from("user_totals").select("tokens_saved, input_tokens, output_tokens, cost_micros, memories, chats").eq("user_id", a.userId).maybeSingle(),
    db.from("user_settings").select("version").eq("user_id", a.userId).maybeSingle(),
    readShareUsage(db as unknown as ShareUsageDb, a.userId),
    readDeveloper(db as unknown as DeveloperDb, a.userId),
    readCeiling(db as unknown as CeilingDb, a.userId),
    readMemoryReset(db as unknown as MemoryResetDb, a.userId),
    readFullReset(db as unknown as FullResetDb, a.userId),
    avatarOf(a.userId),
  ]);
  // supabase-js reports a failed query in its result rather than throwing.
  // A failed read must not look like a missing row: null below means signed
  // out, and the extension forgets its account on that.
  const failed = [profile, plan, usage, memory, device, member, totals, settings].find((r) => r.error);
  if (failed) throw new Error(`readAccount: ${failed.error?.code ?? "failed"}`);
  // A page signed in on the site has no device; a device that is gone signs the caller out.
  if (!profile.data || (a.deviceId !== null && !device.data)) return null;
  const orgRow = member.data as { role: string; organizations: { id: string; name: string } | { id: string; name: string }[] | null } | null;
  const org = Array.isArray(orgRow?.organizations) ? orgRow?.organizations[0] : orgRow?.organizations;
  const rows: AccountRows = {
    month,
    profile: profile.data as AccountRows["profile"],
    plan: plan.data as AccountRows["plan"],
    limits: { monthlyMicros: a.monthlyLimitMicros, lifetimeMicros: a.lifetimeLimitMicros, ceilingMicros },
    usage: usage.data as AccountRows["usage"],
    memory: memory.data as AccountRows["memory"],
    device: (device.data ?? null) as AccountRows["device"],
    org: org && orgRow ? { id: org.id, name: org.name, role: orgRow.role } : null,
    totals: totals.data as AccountRows["totals"],
    settingsVersion: (settings.data as { version: number | string } | null)?.version ?? null,
  };
  const body = accountBody(rows);
  // The profile picture Google gave, beside the user; null shows the initials.
  return { ...body, user: { ...body.user, avatarUrl }, shareUsage, memoryResetAt: reset.at, fullResetAt: fullReset.at, developer };
}

type CeilingDb = { rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string } | null }> };

const MISSING = new Set(["PGRST202", "42883"]);

/**
 * The account's monthly ceiling: account_ceiling_micros (migration 14, the
 * site's ceiling raised by a live free plan that sets one), else before that
 * migration the site's own (spend_ceiling_micros). Null when neither can be
 * read, and the account answers with the plan's limit as before.
 */
export async function readCeiling(db: CeilingDb, userId: string): Promise<number | null> {
  const asNumber = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
  try {
    const own = await db.rpc("account_ceiling_micros", { p_user: userId });
    if (!own.error) return asNumber(own.data);
    if (!MISSING.has(own.error.code ?? "")) return null;
    const site = await db.rpc("spend_ceiling_micros");
    return site.error ? null : asNumber(site.data);
  } catch {
    return null;
  }
}
