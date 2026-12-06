import "server-only";

import { avatarsFor } from "@/lib/account/avatar-read";
import { isPlaceholderEmail } from "@/lib/auth/identity";
import { parseIp, parseRange, rangeHas } from "@/lib/security/ip";
import { supabase } from "@/lib/supabase";

import { windowStart } from "./by-day";
import { isUuid } from "./http";

/**
 * The quick security panel's and the terminal's account search
 * (docs/security.md 5.1): accounts found by id, email, username, display
 * name, or an IP address they were seen at in the security log's last 30
 * days, each with its plan, dates, live devices, block state and the last
 * address the log kept for it. An address also answers with its own block
 * state, so it can be blocked or unblocked from the same place. Reads only
 * the tables the Users and Security pages read, a bounded number of rows.
 */

export const LOOKUP_LIMIT = 20;
/** Addresses are kept 30 days, the same window the Security console reads them in. */
const IP_DAYS = 30;

export type LookupKind = "id" | "ip" | "email" | "name";

export interface LookupBlock {
  id: number;
  target: string;
  source: "manual" | "auto";
  expiresAt: string | null;
}

export interface LookupAccount {
  id: string;
  username: string | null;
  /** The profile picture, or null for the initials. */
  avatarUrl?: string | null;
  displayName: string | null;
  /** The account's own email; null for a placeholder address, which is never shown. */
  email: string | null;
  plan: string;
  status: string;
  createdAt: string;
  lastSeenAt: string | null;
  devices: number;
  /** The newest address the security log kept for the account, under 30 days old. */
  lastIp: string | null;
  lastIpAt: string | null;
  /** The network a block of lastIp's network would cover. */
  lastNetwork: string | null;
  /** The live blocks covering lastIp. */
  ipBlocks: LookupBlock[];
}

export interface LookupAddress {
  ip: string;
  /** The network a block of it would cover: the /24 for IPv4, the /64 for IPv6. */
  network: string;
  blocks: LookupBlock[];
  /** Security events from this address in the last 30 days. */
  events: number;
}

export interface LookupPayload {
  query: string;
  kind: LookupKind | null;
  accounts: LookupAccount[];
  address: LookupAddress | null;
}

type Db = ReturnType<typeof supabase>;
type Profile = { id: string; username: string | null; display_name: string | null; email: string | null; plan_id: string; status: string; created_at: string; last_seen_at: string | null };
const COLUMNS = "id, username, display_name, email, plan_id, status, created_at, last_seen_at";

/** A query as typed: one line, at most 120 characters. */
export function cleanQuery(raw: string | null | undefined): string {
  return (raw ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

/** What the query is: an account id, an address, an email or part of one, or a name. */
export function lookupKind(q: string): LookupKind | null {
  if (!q) return null;
  if (isUuid(String(q))) return "id";
  if (parseIp(q)) return "ip";
  if (q.includes("@")) return "email";
  return "name";
}

/** A LIKE pattern's own characters escaped, so what is typed matches as text. */
const likeText = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** The network a block of one address covers: its /24, or its /64. */
export function networkOf(ip: string): string | null {
  const parsed = parseIp(ip);
  if (!parsed) return null;
  return parseRange(`${parsed.text}/${parsed.family === 4 ? 24 : 64}`)?.text ?? null;
}

async function liveBlocks(db: Db): Promise<(LookupBlock & { range: NonNullable<ReturnType<typeof parseRange>> })[]> {
  const now = Date.now();
  const cols = "id, target, source, expires_at";
  // As active_ip_blocks() reads them: every manual block, and the live automatic ones, which always end.
  const [manual, auto] = await Promise.all([
    db.from("ip_blocks").select(cols).eq("source", "manual").is("lifted_at", null).order("created_at", { ascending: false }).limit(5000),
    db.from("ip_blocks").select(cols).eq("source", "auto").is("lifted_at", null).gt("expires_at", new Date(now).toISOString()).order("created_at", { ascending: false }).limit(5000),
  ]);
  const error = manual.error ?? auto.error;
  if (error) throw new Error(`ip_blocks read failed: ${error.code ?? "unknown"}`);
  const rows = [...(manual.data ?? []), ...(auto.data ?? [])] as Array<{ id: number | string; target: string; source: string; expires_at: string | null }>;
  return rows.flatMap((b) => {
    if (b.expires_at && Date.parse(b.expires_at) <= now) return [];
    const range = parseRange(b.target);
    return range ? [{ id: Number(b.id), target: b.target.replace(/\/(32|128)$/, ""), source: b.source === "auto" ? ("auto" as const) : ("manual" as const), expiresAt: b.expires_at, range }] : [];
  });
}

function covering(blocks: Awaited<ReturnType<typeof liveBlocks>>, ip: string | null): LookupBlock[] {
  const parsed = parseIp(ip);
  if (!parsed) return [];
  return blocks.filter((b) => rangeHas(b.range, parsed)).map(({ id, target, source, expiresAt }) => ({ id, target, source, expiresAt }));
}

async function findProfiles(db: Db, q: string, kind: LookupKind): Promise<{ profiles: Profile[]; events: number }> {
  if (kind === "id") {
    const { data, error } = await db.from("profiles").select(COLUMNS).eq("id", q).limit(1);
    if (error) throw new Error(`profiles read failed: ${error.code ?? "unknown"}`);
    return { profiles: (data ?? []) as Profile[], events: 0 };
  }
  if (kind === "ip") {
    const ip = parseIp(q)!.text;
    const { data, error } = await db.from("security_events").select("user_id").eq("ip", ip).gte("created_at", windowStart(IP_DAYS)).order("created_at", { ascending: false }).limit(1000);
    if (error) throw new Error(`security_events read failed: ${error.code ?? "unknown"}`);
    const rows = (data ?? []) as Array<{ user_id: string | null }>;
    const ids = [...new Set(rows.map((r) => r.user_id).filter((v): v is string => !!v))].slice(0, LOOKUP_LIMIT);
    if (!ids.length) return { profiles: [], events: rows.length };
    const people = await db.from("profiles").select(COLUMNS).in("id", ids);
    if (people.error) throw new Error(`profiles read failed: ${people.error.code ?? "unknown"}`);
    const byId = new Map(((people.data ?? []) as Profile[]).map((p) => [p.id, p]));
    return { profiles: ids.map((id) => byId.get(id)).filter((p): p is Profile => !!p), events: rows.length };
  }
  const low = q.toLowerCase();
  const reads =
    kind === "email"
      ? [db.from("profiles").select(COLUMNS).ilike("email", `%${likeText(low)}%`).order("created_at", { ascending: false }).limit(LOOKUP_LIMIT)]
      : [
          db.from("profiles").select(COLUMNS).ilike("username", `${likeText(low)}%`).order("created_at", { ascending: false }).limit(LOOKUP_LIMIT),
          db.from("profiles").select(COLUMNS).ilike("display_name", `%${likeText(q)}%`).order("created_at", { ascending: false }).limit(LOOKUP_LIMIT),
          db.from("profiles").select(COLUMNS).ilike("email", `${likeText(low)}%`).order("created_at", { ascending: false }).limit(LOOKUP_LIMIT),
        ];
  const answers = await Promise.all(reads);
  const out = new Map<string, Profile>();
  for (const a of answers) {
    if (a.error) throw new Error(`profiles read failed: ${a.error.code ?? "unknown"}`);
    for (const p of (a.data ?? []) as Profile[]) if (!out.has(p.id)) out.set(p.id, p);
  }
  // A placeholder address names no one, so only a real one is found by email.
  const found = [...out.values()].filter((p) => kind !== "email" || (p.email !== null && !isPlaceholderEmail(p.email)));
  // An exact username first, then the newest.
  found.sort((a, b) => Number(b.username === low) - Number(a.username === low) || b.created_at.localeCompare(a.created_at));
  return { profiles: found.slice(0, LOOKUP_LIMIT), events: 0 };
}

export async function lookupAccounts(raw: string | null | undefined, db: Db = supabase()): Promise<LookupPayload> {
  const query = cleanQuery(raw);
  const kind = lookupKind(query);
  if (!kind) return { query, kind, accounts: [], address: null };
  const [{ profiles, events }, blocks] = await Promise.all([findProfiles(db, query, kind), liveBlocks(db)]);
  const ids = profiles.map((p) => p.id);

  const [devices, lastIps, avatars] = await Promise.all([
    ids.length ? db.from("devices").select("user_id").in("user_id", ids).is("revoked_at", null).limit(LOOKUP_LIMIT * 200) : Promise.resolve({ data: [], error: null }),
    // One small read per account, each by the (user_id, created_at) index.
    Promise.all(
      ids.map((id) =>
        db.from("security_events").select("ip, created_at").eq("user_id", id).not("ip", "is", null).gte("created_at", windowStart(IP_DAYS)).order("created_at", { ascending: false }).limit(1),
      ),
    ),
    avatarsFor(ids),
  ]);
  if (devices.error) throw new Error(`devices read failed: ${devices.error.code ?? "unknown"}`);
  const live = new Map<string, number>();
  for (const d of (devices.data ?? []) as Array<{ user_id: string }>) live.set(d.user_id, (live.get(d.user_id) ?? 0) + 1);

  const accounts = profiles.map((p, i): LookupAccount => {
    const last = lastIps[i]?.error ? undefined : ((lastIps[i]?.data ?? [])[0] as { ip: string; created_at: string } | undefined);
    const lastIp = last?.ip ? (parseIp(String(last.ip).replace(/\/(32|128)$/, ""))?.text ?? null) : null;
    return {
      id: p.id,
      username: p.username,
      avatarUrl: avatars.get(p.id) ?? null,
      displayName: p.display_name,
      email: p.email && !isPlaceholderEmail(p.email) ? p.email : null,
      plan: p.plan_id,
      status: p.status,
      createdAt: p.created_at,
      lastSeenAt: p.last_seen_at,
      devices: live.get(p.id) ?? 0,
      lastIp,
      lastIpAt: lastIp ? (last?.created_at ?? null) : null,
      lastNetwork: lastIp ? networkOf(lastIp) : null,
      ipBlocks: covering(blocks, lastIp),
    };
  });

  const ip = kind === "ip" ? parseIp(query)!.text : null;
  return {
    query,
    kind,
    accounts,
    address: ip ? { ip, network: networkOf(ip) ?? ip, blocks: covering(blocks, ip), events } : null,
  };
}
