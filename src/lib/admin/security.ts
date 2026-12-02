import "server-only";

import { headers } from "next/headers";
import { after } from "next/server";

import { addressOf } from "@/lib/security/events";
import { parseIp } from "@/lib/security/ip";
import { supabase } from "@/lib/supabase";

import { windowStart } from "./by-day";
import { readTableStats } from "./database";
import { personName } from "./memory-view";
import { readAll } from "./read-all";
import { summarizeSecurity, type SecurityEventRow } from "./security-summary";
import { blockView, ipView, type SecurityEventView, type SecurityLiftView } from "./security-view";
import type { SecurityPayload } from "./types";

/**
 * /admin/security, the Security console (docs/security.md 5): the security
 * log over the last `days` days added up by kind and day, the tables with
 * Row Level Security off, the operator's own memory views, and, from
 * migration 20261203000000_security_core, the recent events with their
 * address and route, the addresses that look suspicious, the blocks and the
 * lifts. Before that migration the console says so and shows the rest.
 * Raw addresses are only read from rows under 30 days old; older rows no
 * longer hold one.
 */

const MAX_EVENTS = 200_000;
const RECENT_VIEWS = 50;
const RECENT_EVENTS = 200;
const TOP_IPS = 50;
/** Addresses are kept 30 days, so the per address view never looks further back. */
const IP_DAYS = 30;

type Db = ReturnType<typeof supabase>;

/** Postgres's "no such column" and "no such table", and PostgREST's "no such function": the migration has not run. */
const MISSING = new Set(["42703", "42P01", "PGRST202", "PGRST204", "PGRST205", "42883"]);

/**
 * The security log by kind and UTC day. From migration
 * 20261204000000_audit_fixes the database adds it up (admin_security_counts),
 * so a flood of rows costs the page nothing; before it, the rows are read,
 * up to MAX_EVENTS.
 */
async function readCounts(db: Db, days: number): Promise<SecurityEventRow[]> {
  const grouped = await db.rpc("admin_security_counts", { p_since: windowStart(days) });
  if (!grouped.error) {
    return ((grouped.data ?? []) as Array<{ kind: string; day: string; hits: number | string }>).map((r) => ({
      kind: r.kind,
      created_at: `${r.day}T12:00:00.000Z`,
      hits: Number(r.hits),
    }));
  }
  if (!MISSING.has(grouped.error.code ?? "")) throw new Error(`security counts read failed: ${grouped.error.code ?? "unknown"}`);
  return readRows(db, days);
}

async function readRows(db: Db, days: number): Promise<SecurityEventRow[]> {
  const page = (columns: string) => (a: number, b: number) =>
    db.from("security_events").select(columns).gte("created_at", windowStart(days)).order("created_at", { ascending: false }).order("id", { ascending: false }).range(a, b) as unknown as PromiseLike<{ data: SecurityEventRow[] | null; error: { code?: string } | null }>;
  try {
    return await readAll<SecurityEventRow>(page("kind, created_at, hits"), MAX_EVENTS);
  } catch (err) {
    if (!(err instanceof Error) || !/42703|PGRST204/.test(err.message)) throw err;
    return readAll<SecurityEventRow>(page("kind, created_at"), MAX_EVENTS);
  }
}

async function names(db: Db, userIds: string[]): Promise<Map<string, string>> {
  if (!userIds.length) return new Map();
  const { data } = await db.from("profiles").select("id, display_name, username").in("id", userIds);
  return new Map((data ?? []).map((p) => [p.id as string, (p.username as string | null) ?? personName(p)]));
}

interface ConsoleParts {
  migrated: boolean;
  recent: SecurityEventView[];
  ips: SecurityPayload["ips"];
  blocks: SecurityPayload["blocks"];
  lifts: SecurityLiftView[];
}

async function readConsole(db: Db): Promise<ConsoleParts> {
  const empty: ConsoleParts = { migrated: false, recent: [], ips: [], blocks: [], lifts: [] };
  const [recent, ips, blocks, lifts] = await Promise.all([
    db.from("security_events").select("id, kind, user_id, ip, route, reason, country, hits, created_at").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(RECENT_EVENTS),
    db.rpc("admin_security_ips", { p_since: windowStart(IP_DAYS), p_limit: TOP_IPS }),
    db.from("ip_blocks").select("id, target, source, reason, created_at, expires_at, lifted_at").order("created_at", { ascending: false }).limit(100),
    db.from("security_lifts").select("id, kind, label, reason, created_at, expires_at").is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(100),
  ]);
  const errors = [recent.error, ips.error, blocks.error, lifts.error].filter((e): e is NonNullable<typeof e> => !!e);
  if (errors.some((e) => MISSING.has(e.code ?? ""))) return empty;
  if (errors.length) throw new Error(`security console read failed: ${errors[0].code ?? "unknown"}`);

  // Every visit drops what the 30 day promise covers, once the page is out, on top of the hourly upkeep.
  after(async () => {
    const { error } = await db.rpc("security_forget_old_ips", { p_limit: 50_000 });
    if (error) console.error("security_forget_old_ips failed", error.code);
  });

  type EventRow = { id: number; kind: string; user_id: string | null; ip: string | null; route: string | null; reason: string | null; country: string | null; hits: number | null; created_at: string };
  const rows = (recent.data ?? []) as EventRow[];
  const people = await names(db, [...new Set(rows.map((r) => r.user_id).filter((v): v is string => !!v))]);
  return {
    migrated: true,
    recent: rows.map((r) => ({
      id: Number(r.id),
      at: r.created_at,
      kind: r.kind,
      ip: r.ip,
      account: r.user_id ? (people.get(r.user_id) ?? "A deleted account") : null,
      route: r.route,
      reason: r.reason,
      country: r.country,
      hits: r.hits ?? 1,
    })),
    ips: ((ips.data ?? []) as Parameters<typeof ipView>[0][]).map((r) => ipView(r)),
    blocks: ((blocks.data ?? []) as Parameters<typeof blockView>[0][]).map((r) => blockView(r)),
    lifts: ((lifts.data ?? []) as Array<{ id: number; kind: string; label: string; reason: string; created_at: string; expires_at: string }>).map((l) => ({
      id: Number(l.id),
      kind: l.kind === "device" ? "device" : "ip",
      label: l.label,
      reason: l.reason,
      createdAt: l.created_at,
      expiresAt: l.expires_at,
    })),
  };
}

export async function loadSecurity(days: number): Promise<SecurityPayload> {
  const db = supabase();
  const [events, tables, views, parts, head] = await Promise.all([
    readCounts(db, days),
    readTableStats(),
    db.from("security_events").select("user_id, org_id, created_at").eq("kind", "admin_viewed_memory").order("created_at", { ascending: false }).limit(RECENT_VIEWS),
    readConsole(db),
    headers(),
  ]);
  if (views.error) throw new Error(`security_events read failed: ${views.error.code}`);

  const rows = (views.data ?? []) as Array<{ user_id: string | null; org_id: string | null; created_at: string }>;
  const orgIds = [...new Set(rows.map((r) => r.org_id).filter((v): v is string => !!v))];
  const [person, orgs] = await Promise.all([
    names(db, [...new Set(rows.map((r) => r.user_id).filter((v): v is string => !!v))]),
    orgIds.length ? db.from("organizations").select("id, name").in("id", orgIds) : Promise.resolve({ data: [] }),
  ]);
  const org = new Map((orgs.data ?? []).map((o) => [o.id as string, o.name as string]));

  const { daily, counts } = summarizeSecurity(events, days);
  return {
    days,
    daily,
    counts,
    rlsOff: tables.filter((t) => !t.rls),
    memoryViews: rows.map((r) => ({
      at: r.created_at,
      label: r.org_id ? `Organization ${org.get(r.org_id) ?? "since deleted"}` : r.user_id ? (person.get(r.user_id) ?? "A deleted account") : "A deleted account or organization",
    })),
    ...parts,
    you: parseIp(addressOf(head))?.text ?? null,
  };
}
