import "server-only";

import { avatarsFor } from "@/lib/account/avatar-read";
import { supabase } from "@/lib/supabase";

import { readPaid, readRevenue } from "./billing";
import { encodeCursor, isMissing, nextCursor, toPersonActivity, type Cursor, type PeopleSort, type PeopleWindow, type PersonActivity } from "./activity";
import { windowStart } from "./by-day";
import { readDevelopers, type DevelopersDb } from "./developers";
import { readAll } from "./read-all";
import { STAT_DAYS } from "./statistics";
import { confirmedSignUps, num, type DailyTotalsRow } from "./totals";
import type { UsersPayload } from "./types";
import { joinUsers, monthKey, toPlans, withActivity, type ProfileRow } from "./user-rows";

/**
 * /admin/users a page at a time (docs/accounts.md 9). admin_people() picks
 * the page in the database, sorted and searched there, and everything the
 * table shows beside each row is read for that page's ids alone, so no read
 * grows with the number of accounts. The counts above the table are added
 * up in the database too. The sign ups by day are confirmed sign ups from
 * daily_totals, the same number Statistics shows.
 */
export const PAGE_SIZE = 50;

export const PROFILE_COLUMNS =
  "id, username, plan_id, status, created_at, last_seen_at, monthly_limit_micros, lifetime_limit_micros, daily_limit_micros, first_build_limit_micros, first_build_at";

export async function readPlans() {
  const { data, error } = await supabase()
    .from("plans")
    .select("id, name, monthly_limit_micros, lifetime_limit_micros, daily_limit_micros, first_build_limit_micros")
    .order("monthly_limit_micros");
  if (error) throw new Error(`plans read failed: ${error.code}`);
  return toPlans(data ?? []);
}

export interface UsersQuery {
  sort: PeopleSort;
  window: PeopleWindow;
  query: string;
  after: Cursor | null;
}

type Activity = PersonActivity;

/** The page's ids, in order, with their activity; or null before the migration. */
async function readPage(q: UsersQuery): Promise<Activity[] | null> {
  const { data, error } = await supabase().rpc("admin_people", {
    p_sort: q.sort,
    p_window: q.window,
    p_query: q.query,
    p_limit: PAGE_SIZE + 1,
    p_after_num: q.after?.num ?? null,
    p_after_at: q.after?.at ?? null,
    p_after_id: q.after?.id ?? null,
  });
  if (isMissing(error)) return null;
  if (error) throw new Error(`people read failed: ${error.code}`);
  return ((data ?? []) as Record<string, unknown>[]).map(toPersonActivity);
}

/** Before migration 20261126300000_admin_people: the newest accounts, searched by username, a page at a time. */
async function readNewest(q: UsersQuery): Promise<Activity[]> {
  let read = supabase().from("profiles").select("id").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(PAGE_SIZE + 1);
  if (q.query) read = read.ilike("username", `${q.query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  if (q.after?.at) {
    // Both come from decodeCursor (a parsed time and a uuid), and are written out again so nothing else reaches the filter.
    const at = new Date(q.after.at).toISOString();
    read = read.or(`created_at.lt.${at},and(created_at.eq.${at},id.lt.${q.after.id})`);
  }
  const { data, error } = await read;
  if (error) throw new Error(`profiles read failed: ${error.code}`);
  return (data ?? []).map((r) => toPersonActivity({ user_id: r.id }));
}

export async function loadUsers(asked: UsersQuery): Promise<UsersPayload> {
  const db = supabase();
  const month = monthKey();
  const [page, levels, monthDays, plans, daily] = await Promise.all([
    readPage(asked),
    db.rpc("admin_levels"),
    db.from("daily_totals").select("cost_micros").gte("day", month),
    readPlans(),
    readAll<DailyTotalsRow>((a, b) => db.from("daily_totals").select("day, new_users").gte("day", windowStart(STAT_DAYS).slice(0, 10)).order("day").range(a, b), 1000),
  ]);
  if (monthDays.error) throw new Error(`daily totals read failed: ${monthDays.error.code}`);
  if (levels.error && !isMissing(levels.error)) throw new Error(`levels read failed: ${levels.error.code}`);

  const ready = page !== null;
  // Before the migration only the newest accounts can be paged, so the sort is joined, over all time.
  const q: UsersQuery = ready ? asked : { sort: "joined", window: "all", query: asked.query, after: asked.sort === "joined" ? asked.after : null };
  const picked = page ?? (await readNewest(q));
  const shown = picked.slice(0, PAGE_SIZE);
  const ids = shown.map((p) => p.id);

  const level = levels.error ? null : ((Array.isArray(levels.data) ? levels.data[0] : levels.data) as Record<string, unknown> | undefined);
  const counted = level ? null : await Promise.all([
    db.from("profiles").select("id", { count: "exact", head: true }),
    db.from("profiles").select("id", { count: "exact", head: true }).eq("status", "suspended"),
    db.from("devices").select("id", { count: "exact", head: true }).is("revoked_at", null),
  ]);

  const [profiles, members, devices, monthRows, totals, files] = ids.length
    ? await Promise.all([
        db.from("profiles").select(`${PROFILE_COLUMNS}, display_name, share_usage`).in("id", ids),
        db.from("org_members").select("user_id, org_id, role, organizations(name)").in("user_id", ids),
        // At most 200 live devices an account, so a page reads a bounded number.
        db.from("devices").select("user_id").in("user_id", ids).is("revoked_at", null).limit(PAGE_SIZE * 200),
        db.from("usage_monthly").select("user_id, requests, cost_micros").eq("month", month).in("user_id", ids),
        db.from("user_totals").select("user_id, tokens_saved, cost_micros").in("user_id", ids),
        db.from("memory_files").select("user_id, bytes").in("user_id", ids),
      ])
    : [];
  const fallbackShare = profiles?.error?.code === "42703";
  const people = fallbackShare ? await db.from("profiles").select(`${PROFILE_COLUMNS}, display_name`).in("id", ids) : profiles;
  for (const r of [people, members, devices, monthRows, totals, files]) if (r?.error) throw new Error(`account read failed: ${r.error.code}`);

  const byId = new Map(((people?.data ?? []) as unknown as (ProfileRow & { display_name?: string | null; share_usage?: boolean })[]).map((p) => [p.id, p]));
  const ordered = shown.map((p) => byId.get(p.id)).filter((p): p is NonNullable<typeof p> => !!p);
  const base = joinUsers(ordered, {
    members: (members?.data ?? []).map((m) => {
      const org = m.organizations as unknown as { name: string } | { name: string }[] | null;
      return { user_id: m.user_id as string, org_id: m.org_id as string, role: m.role as string, org_name: (Array.isArray(org) ? org[0]?.name : org?.name) ?? null };
    }),
    devices: (devices?.data ?? []) as { user_id: string }[],
    month: (monthRows?.data ?? []) as { user_id: string; requests: unknown; cost_micros: unknown }[],
    totals: (totals?.data ?? []) as { user_id: string; tokens_saved: unknown; cost_micros: unknown }[],
    files: (files?.data ?? []) as { user_id: string; bytes: unknown }[],
  });
  // A small word beside a developer account's name; null before the dev round's migration, and none show.
  const developers = await readDevelopers(db as unknown as DevelopersDb, ordered.map((p) => p.id));
  const [avatars, paid, revenue] = await Promise.all([avatarsFor(ordered.map((p) => p.id)), readPaid(ordered.map((p) => p.id)), readRevenue()]);
  const rows = withActivity(base, ordered, shown, ready).map((r) => ({
    ...(developers?.has(r.id) ? { ...r, developer: true } : r),
    avatarUrl: avatars.get(r.id) ?? null,
    paidMicros: paid?.get(r.id)?.paidMicros ?? 0,
  }));

  const last = rows.at(-1);
  return {
    ready,
    rows,
    next: picked.length > PAGE_SIZE && last ? encodeCursor(nextCursor(last, q.sort)) : null,
    sort: q.sort,
    window: q.window,
    query: q.query,
    counts: {
      accounts: level ? num(level.accounts) : (counted?.[0].count ?? 0),
      suspended: level ? num(level.suspended) : (counted?.[1].count ?? 0),
      liveDevices: level ? num(level.live_devices) : (counted?.[2].count ?? 0),
      monthCostMicros: (monthDays.data ?? []).reduce((s, d) => s + num(d.cost_micros), 0),
      paidMonthMicros: revenue?.monthMicros ?? 0,
      paidMicros: revenue?.lifetimeMicros ?? 0,
    },
    billingReady: paid !== null && revenue !== null,
    signups: confirmedSignUps(daily, STAT_DAYS),
    plans,
  };
}
