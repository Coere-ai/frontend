import "server-only";

import { readOrgIndex } from "@/lib/memory/org-index";
import { supabase } from "@/lib/supabase";

import { effectiveAccess, parseAccess, type OrgAccess } from "./access";
import { memberFacingTokens, memberTokensSaved } from "./member-usage";
import type { Membership } from "./membership";
import { parseRole, type Role } from "./roles";
import { sectionChoices } from "./sections";

/**
 * Everything the Console's Organization section shows a member
 * (GET /api/v1/org/page), read with the secret key for the organization
 * the person belongs to (found from their own membership first), so
 * nothing reaches another organization. The graph itself comes from
 * GET /api/v1/org/index, cut to the sections this person may read; here the
 * index is read only to count what each member brought.
 */

export interface OrgMember {
  userId: string;
  name: string;
  /** The username the member signs in with, for an admin to tell members apart and invite them. */
  username: string | null;
  /** Always null: accounts hold no email a person gave. Kept so the answer keeps its shape (docs/accounts.md 8.11). */
  email: null;
  role: Role;
  /** Their own access object, or null when the organization's default applies. */
  access: OrgAccess | null;
  effective: OrgAccess;
  shareMemory: boolean;
  joinedAt: string;
  /**
   * 0 while the member has usage statistics off: tokens saved is a feature
   * count (member-usage.ts). The choice itself is not in the answer.
   */
  tokensSaved: number;
  memoriesShared: number;
}

export interface OrgInvite {
  id: string;
  name: string;
  role: Role;
  createdAt: string;
  expiresAt: string;
}

export interface OrgPageData {
  id: string;
  name: string;
  plan: string;
  sharedSections: string[];
  defaultAccess: OrgAccess;
  totals: { tokensSaved: number; memories: number; chats: number; members: number; costMicros: number; monthCostMicros: number };
  members: OrgMember[];
  invites: OrgInvite[];
  /** Every section an admin may share: the base ones, then any the graph or the settings name. */
  sections: Array<{ key: string; name: string }>;
}

const n = (v: unknown): number => Number(v ?? 0) || 0;

/** The first day of this month in UTC, as usage_monthly keys months. */
const thisMonth = (now = new Date()): string => `${now.toISOString().slice(0, 7)}-01`;

/** A person as the page names them: their display name, else their username. */
export const nameOf = (p: { display_name?: string | null; username?: string | null } | undefined): string => p?.display_name || p?.username || "A member";

export async function readOrgPage(m: Membership): Promise<OrgPageData | null> {
  const db = supabase();
  const [{ data: org }, { data: totals }, { data: rows }] = await Promise.all([
    db.from("organizations").select("id, name, plan_id, shared_sections, default_access").eq("id", m.orgId).maybeSingle(),
    db.from("org_totals").select("tokens_saved, memories, chats, members, cost_micros").eq("org_id", m.orgId).maybeSingle(),
    db.from("org_members").select("user_id, role, access, share_memory, joined_at").eq("org_id", m.orgId).order("joined_at"),
  ]);
  if (!org) return null;
  const ids = (rows ?? []).map((r) => r.user_id as string);
  const [shared, { data: userTotals }, { data: months }, index] = await Promise.all([
    db.from("profiles").select("id, username, display_name, share_usage").in("id", ids),
    db.from("user_totals").select("user_id, tokens_saved").in("user_id", ids),
    db.from("usage_monthly").select("cost_micros").in("user_id", ids).eq("month", thisMonth()),
    readOrgIndex(m.orgId),
  ]);
  // Before the activity migration there is no usage statistics choice: everyone shares.
  const { data: profiles } = shared.error?.code === "42703" ? await db.from("profiles").select("id, username, display_name").in("id", ids) : shared;
  const profile = new Map(((profiles ?? []) as Array<{ id: string; username?: string | null; display_name?: string | null; share_usage?: boolean | null }>).map((p) => [p.id, p]));
  const saved = new Map((userTotals ?? []).map((t) => [t.user_id as string, n(t.tokens_saved)]));
  const brought = new Map<string, number>();
  for (const f of index?.facts ?? []) if (f.contributor) brought.set(f.contributor, (brought.get(f.contributor) ?? 0) + 1);

  const counted = (rows ?? []).map((r) => ({
    userId: r.user_id,
    name: nameOf(profile.get(r.user_id)),
    username: profile.get(r.user_id)?.username ?? null,
    email: null,
    role: parseRole(r.role) ?? "member",
    access: parseAccess(r.access),
    effective: effectiveAccess(r.access, org.default_access),
    shareMemory: r.share_memory,
    joinedAt: r.joined_at,
    ...memberTokensSaved(saved.get(r.user_id) ?? 0, profile.get(r.user_id)?.share_usage),
    memoriesShared: brought.get(r.user_id) ?? 0,
  }));
  const tokens = memberFacingTokens(n(totals?.tokens_saved), counted);
  const members: OrgMember[] = tokens.members;

  let invites: OrgInvite[] = [];
  if (m.role === "admin") {
    const { data } = await db
      .from("org_invites")
      .select("id, user_id, role, created_at, expires_at")
      .eq("org_id", m.orgId)
      .is("accepted_at", null)
      .is("declined_at", null)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false });
    const invited = (data ?? []).map((i) => i.user_id as string);
    const { data: people } = invited.length ? await db.from("profiles").select("id, username, display_name").in("id", invited) : { data: [] };
    const who = new Map((people ?? []).map((p) => [p.id as string, p]));
    invites = (data ?? []).map((i) => ({ id: i.id, name: who.get(i.user_id)?.username ?? nameOf(who.get(i.user_id)), role: parseRole(i.role) ?? "member", createdAt: i.created_at, expiresAt: i.expires_at }));
  }

  return {
    id: org.id,
    name: org.name,
    plan: org.plan_id,
    sharedSections: org.shared_sections ?? [],
    defaultAccess: effectiveAccess(null, org.default_access),
    totals: {
      tokensSaved: tokens.total,
      memories: n(totals?.memories),
      chats: n(totals?.chats),
      members: n(totals?.members) || members.length,
      costMicros: n(totals?.cost_micros),
      monthCostMicros: (months ?? []).reduce((s, r) => s + n(r.cost_micros), 0),
    },
    members,
    invites,
    sections: sectionChoices(index?.sections ?? [], org.shared_sections ?? []),
  };
}
