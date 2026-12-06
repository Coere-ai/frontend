import "server-only";

import { avatarOf } from "@/lib/account/avatar-read";
import { supabase } from "@/lib/supabase";

import { readFullReset, type FullResetDb } from "@/lib/v1/full-reset-state";
import { readMemoryReset, type MemoryResetDb } from "@/lib/v1/memory-reset-state";
import { toSpend } from "@/lib/v1/spend";

import { readAccountBilling } from "./billing";
import { readAccountCeiling, readCeilingInForce, withCeiling } from "./ceiling-read";
import { readDevelopers, type DevelopersDb } from "./developers";
import { isMissing, rangeDates, toActivityDays, toBreakdown, toPeak, yearDates, type RangeKey } from "./activity";
import { num, toTotals } from "./totals";
import type { UserDetailPayload } from "./types";
import { joinUsers, monthKey, withoutFeatureCounts, type ProfileRow } from "./user-rows";
import { PROFILE_COLUMNS, readPlans } from "./users";

type Rpc = { data: unknown; error: { code?: string } | null };
const rowsOf = (r: Rpc) => (Array.isArray(r.data) ? (r.data as Record<string, unknown>[]) : []);

/**
 * One account for /admin/users/<id>: its row as the table shows it, its
 * running totals, this month, its memory file, every device, its spend
 * limits as the gate reads them (spend_state), each with what it has spent
 * against it, and its own activity: a year by day, its peak times over the
 * range in time zone `tz`, and what it moved where over the range. Null when
 * there is no such account. Every query names this one user id.
 *
 * A person with usage statistics off has objected to their feature counts
 * being used. Their activity readers are never called, the answer carries
 * no year, peak or breakdown, and their running feature counts read 0, even
 * the ones kept from before they turned it off. Billing stays.
 */
export async function loadUser(id: string, range: RangeKey = "30d", tz = "UTC", now: number = Date.now()): Promise<UserDetailPayload | null> {
  const db = supabase();
  let read = await db.from("profiles").select(`${PROFILE_COLUMNS}, display_name, memory_sync, include_sensitive, share_usage`).eq("id", id).maybeSingle();
  // Before the activity migration there is no usage statistics choice: everyone shares.
  if (read.error?.code === "42703") read = await db.from("profiles").select(`${PROFILE_COLUMNS}, display_name, memory_sync, include_sensitive`).eq("id", id).maybeSingle();
  const { data: profile, error } = read;
  if (error) throw new Error(`profiles read failed: ${error.code}`);
  if (!profile) return null;

  const r = rangeDates(range, now);
  const year = yearDates(now);
  const shareUsage = (profile as { share_usage?: boolean }).share_usage !== false;
  const none: Rpc = { data: [], error: null };
  const peakIn = (zone: string) => db.rpc("admin_user_peak", { p_user: id, p_from: r.from, p_to: r.to, p_tz: zone });
  const [days, peakFirst, breakdown] = (
    shareUsage
      ? await Promise.all([
          db.rpc("admin_user_days", { p_user: id, p_from: year.from, p_to: year.to }),
          peakIn(tz),
          db.rpc("admin_user_breakdown", { p_user: id, p_from: r.from, p_to: r.to }),
        ])
      : [none, none, none]
  ) as Rpc[];
  // A zone Postgres does not know is read in UTC, and the answer says so.
  let zone = tz;
  let peak = peakFirst;
  if (shareUsage && peak?.error?.code === "22023" && tz !== "UTC") {
    zone = "UTC";
    peak = (await peakIn("UTC")) as Rpc;
  }
  const activityReady = ![days!, peak!, breakdown!].some((x) => isMissing(x.error));
  if (activityReady) for (const x of [days!, peak!, breakdown!]) if (x.error) throw new Error(`activity read failed: ${x.error.code}`);

  const [member, devices, month, totals, file, plans, spend, siteCeiling, accountCeiling, growthView, memoryReset, fullReset, developers] = await Promise.all([
    db.from("org_members").select("user_id, org_id, role, organizations(name)").eq("user_id", id).maybeSingle(),
    db
      .from("devices")
      .select("id, name, token_hint, extension_version, created_at, last_used_at, revoked_at, revoked_reason")
      .eq("user_id", id)
      .order("created_at", { ascending: false })
      .limit(200),
    db.from("usage_monthly").select("user_id, requests, input_tokens, output_tokens, cost_micros").eq("user_id", id).eq("month", monthKey()).maybeSingle(),
    db.from("user_totals").select("*").eq("user_id", id).maybeSingle(),
    db.from("memory_files").select("user_id, bytes, memories, chats, uploaded_at").eq("user_id", id).maybeSingle(),
    readPlans(),
    db.rpc("spend_state", { p_user: id }),
    readCeilingInForce(),
    readAccountCeiling(id).catch(() => null),
    db.rpc("growth_account_view", { p_user: id }),
    readMemoryReset(db as unknown as MemoryResetDb, id),
    readFullReset(db as unknown as FullResetDb, id),
    readDevelopers(db as unknown as DevelopersDb, [id]),
  ]);
  // The account's own ceiling, raised by a live free plan, in place of the site's.
  const ceiling = accountCeiling === null ? siteCeiling : { ...siteCeiling, micros: accountCeiling };
  const gv = !growthView.error && growthView.data && typeof growthView.data === "object" ? (growthView.data as Record<string, unknown>) : null;
  const grant = gv?.grant && typeof gv.grant === "object" ? (gv.grant as Record<string, unknown>) : null;
  for (const r of [member, devices, month, totals, file, spend]) if (r.error) throw new Error(`account read failed: ${r.error.code}`);

  const org = member.data ? (member.data.organizations as unknown as { name: string } | { name: string }[] | null) : null;
  const orgName = Array.isArray(org) ? (org[0]?.name ?? null) : (org?.name ?? null);
  const live = (devices.data ?? []).filter((d) => !d.revoked_at).map(() => ({ user_id: id }));
  const [row] = joinUsers([profile as unknown as ProfileRow], {
    members: member.data ? [{ user_id: id, org_id: member.data.org_id as string, role: member.data.role as string, org_name: orgName }] : [],
    devices: live,
    month: month.data ? [month.data as { user_id: string; requests: unknown; cost_micros: unknown }] : [],
    totals: totals.data ? [totals.data as { user_id: string; tokens_saved: unknown; cost_micros: unknown }] : [],
    files: file.data ? [file.data as { user_id: string; bytes: unknown }] : [],
  });
  if (!row) return null;

  return {
    user: {
      ...row,
      tokensSaved: shareUsage ? row.tokensSaved : 0,
      displayName: (profile.display_name as string | null) ?? null,
      memorySync: profile.memory_sync !== false,
      includeSensitive: profile.include_sensitive === true,
      developer: developers === null ? null : developers.has(id),
      avatarUrl: await avatarOf(id),
    },
    totals: withoutFeatureCounts(toTotals(totals.data), shareUsage),
    month: {
      costMicros: num(month.data?.cost_micros),
      requests: num(month.data?.requests),
      inputTokens: num(month.data?.input_tokens),
      outputTokens: num(month.data?.output_tokens),
    },
    memory: file.data
      ? { bytes: num(file.data.bytes), memories: num(file.data.memories), chats: num(file.data.chats), uploadedAt: (file.data.uploaded_at as string | null) ?? null }
      : null,
    devices: (devices.data ?? []).map((d) => ({
      id: d.id as string,
      name: d.name as string,
      hint: d.token_hint as string,
      version: (d.extension_version as string | null) ?? null,
      createdAt: d.created_at as string,
      lastUsedAt: (d.last_used_at as string | null) ?? null,
      revokedAt: (d.revoked_at as string | null) ?? null,
      revokedReason: (d.revoked_reason as string | null) ?? null,
    })),
    plans,
    growth: gv
      ? {
          grant: grant ? { planId: String(grant.planId ?? ""), endsAt: typeof grant.endsAt === "string" ? grant.endsAt : null, forever: grant.forever === true, source: String(grant.source ?? "") } : null,
          creditMicros: num(gv.creditMicros),
          joined: num(gv.joined),
          qualified: num(gv.qualified),
        }
      : null,
    memoryReset,
    fullReset,
    spend: withCeiling(toSpend(((Array.isArray(spend.data) ? spend.data[0] : spend.data) as Record<string, unknown> | undefined) ?? {}), ceiling, num(month.data?.cost_micros)),
    billing: await readAccountBilling(id),
    activity: {
      ready: activityReady,
      shareUsage,
      range: r,
      tz: zone,
      year: activityReady ? toActivityDays(rowsOf(days!)) : [],
      // toPeak fills every cell, so with nothing read there is no grid at all.
      peak: activityReady && shareUsage ? toPeak(rowsOf(peak!)) : [],
      breakdown: activityReady ? toBreakdown(rowsOf(breakdown!)) : [],
    },
  };
}
