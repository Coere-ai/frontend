import "server-only";

import { supabase } from "@/lib/supabase";

import { orgIndexPath, orgMemberPartPath, userIndexPath, type MemoryIndex } from "./index-types";
import { memberPart } from "./org-cut";
import { liveMemberIds } from "./org-live";
import { mergeParts, partsKey, type MemberPart } from "./org-merge";
import { getJson, listFolder, listStamps, putJson, removePaths } from "./storage";

/**
 * The organization's shared knowledge graph on the server (docs/accounts.md
 * 14.2). Each contributing member's part sits at
 * `org/<org id>/members/<user id>.json`; the merged graph at
 * `org/<org id>/index.json`, with its counts in `org_memory` and the
 * organization's totals set by `set_org_memory_totals`.
 *
 * The signatures are stable; the dashboard calls them too:
 *   writeMemberPart(orgId, userId, index)  cut and store one member's part
 *   removeMemberPart(orgId, userId)        drop one member's part
 *   rebuildOrgIndex(orgId)                 merge the parts into the graph
 *   refreshMemberPart(orgId, userId, index?)  decide from the member's row, write or remove, then rebuild
 *                                          (index: their index if in hand, else read from Storage)
 *   refreshOrgParts(orgId)                 re-cut every member's part (after shared sections change), then rebuild
 * Leave, remove and the share switch: change the row first, then call
 * refreshMemberPart, which removes the part of anyone no longer contributing.
 */

interface OrgRow {
  shared_sections: string[] | null;
  default_access: unknown;
}

interface MemberRow {
  user_id: string;
  access: unknown;
  share_memory: boolean;
}

async function readOrg(orgId: string): Promise<OrgRow | null> {
  const { data } = await supabase().from("organizations").select("shared_sections, default_access").eq("id", orgId).maybeSingle<OrgRow>();
  return data;
}

async function readMembers(orgId: string): Promise<MemberRow[]> {
  const { data, error } = await supabase().from("org_members").select("user_id, access, share_memory").eq("org_id", orgId);
  if (error) throw new Error(`org_members read failed: ${error.code}`);
  return (data ?? []) as MemberRow[];
}

/** The members whose own memory backup is on (profiles.memory_sync); the others never contribute (org-live.ts). */
async function backupOn(userIds: readonly string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const { data, error } = await supabase().from("profiles").select("id, memory_sync").in("id", [...userIds]);
  if (error) throw new Error(`profiles read failed: ${error.code}`);
  return new Set(((data ?? []) as Array<{ id: string; memory_sync: boolean }>).filter((p) => p.memory_sync).map((p) => p.id));
}

/** The members who contribute now, read fresh. */
async function contributing(members: readonly MemberRow[], org: OrgRow): Promise<Set<string>> {
  return liveMemberIds(members, org, await backupOn(members.map((m) => m.user_id)));
}

/** Cuts the member's index to the shared sections, drops every sensitive memory, and stores it. */
export async function writeMemberPart(orgId: string, userId: string, index: MemoryIndex): Promise<void> {
  const org = await readOrg(orgId);
  if (!org) return;
  await putJson(orgMemberPartPath(orgId, userId), memberPart(index, org.shared_sections ?? []));
}

export async function removeMemberPart(orgId: string, userId: string): Promise<void> {
  await removePaths([orgMemberPartPath(orgId, userId)]);
}

/** Rebuilds after one whose members changed while it ran, before giving up on a busy organization. */
const REBUILD_ROUNDS = 3;

/** The members who contribute now and their stored parts, as a key to compare two reads by. */
async function liveMembers(orgId: string): Promise<{ live: Set<string>; key: string } | null> {
  const org = await readOrg(orgId);
  if (!org) return null;
  const members = await readMembers(orgId);
  const live = await contributing(members, org);
  const stamps = await listStamps(`org/${orgId}/members`);
  return { live, key: partsKey(live, stamps) + `|${(org.shared_sections ?? []).join(",")}` };
}

/**
 * Merges the parts of the members who contribute now. A part left by
 * someone who no longer does (they left, were removed, turned sharing off
 * or turned their memory backup off) is deleted here, so the graph heals
 * even if a removal was missed or a commit raced it.
 *
 * Rebuilds are not serialised, so one that read the members before someone
 * left, or read a member's part before their next commit wrote it, could
 * write last and put the old facts back. Each run reads the members and
 * their parts' stamps again after writing and runs once more when they
 * changed, so the last writer always matches the parts as they are.
 */
export async function rebuildOrgIndex(orgId: string): Promise<void> {
  for (let round = 0; round < REBUILD_ROUNDS; round++) {
    const before = await liveMembers(orgId);
    if (!before) return;
    await mergeOnce(orgId, before.live);
    const after = await liveMembers(orgId);
    if (!after || after.key === before.key) return;
  }
}

async function mergeOnce(orgId: string, live: Set<string>): Promise<void> {
  const db = supabase();
  const org = await readOrg(orgId);
  if (!org) return;
  const stored = await listFolder(`org/${orgId}/members`);
  const stale = stored.filter((name) => !live.has(name.replace(/\.json$/, "")));
  await removePaths(stale.map((name) => `org/${orgId}/members/${name}`));

  const parts: MemberPart[] = [];
  await Promise.all(
    [...live].map(async (userId) => {
      const index = await getJson<MemoryIndex>(orgMemberPartPath(orgId, userId));
      if (index && index.v === 1) parts.push({ userId, index });
    }),
  );

  const shared = org.shared_sections ?? [];
  let row: Record<string, unknown>;
  if (parts.length === 0) {
    await removePaths([orgIndexPath(orgId)]);
    row = { index_path: null, index_bytes: 0, entities: 0, facts: 0, relations: 0, sources: 0, contributors: 0 };
  } else {
    const merged = mergeParts(parts, shared);
    const bytes = await putJson(orgIndexPath(orgId), merged);
    row = {
      index_path: orgIndexPath(orgId),
      index_bytes: bytes,
      entities: merged.entities.length,
      facts: merged.facts.length,
      relations: merged.relations.length,
      sources: merged.sources.length,
      contributors: parts.length,
    };
  }
  const { error } = await db.from("org_memory").upsert({ org_id: orgId, ...row, updated_at: new Date().toISOString() }, { onConflict: "org_id" });
  if (error) console.error("org_memory write failed", error.code);
  const totals = await db.rpc("set_org_memory_totals", { p_org: orgId });
  if (totals.error) console.error("set_org_memory_totals failed", totals.error.code);
}

/** Writes or removes one member's part from their row and their index, then merges. */
export async function refreshMemberPart(orgId: string, userId: string, inHand?: MemoryIndex): Promise<void> {
  const org = await readOrg(orgId);
  if (!org) return;
  const { data: member } = await supabase()
    .from("org_members")
    .select("user_id, access, share_memory")
    .eq("org_id", orgId)
    .eq("user_id", userId)
    .maybeSingle<MemberRow>();
  // Read after the person's backup switch, which setMemoryBackup writes before it deletes: a commit that
  // raced "backup off" finds it off here and removes the part instead of writing it back.
  const live = member ? await contributing([member], org) : new Set<string>();
  const index = live.has(userId) ? (inHand ?? (await getJson<MemoryIndex>(userIndexPath(userId)))) : null;
  if (index) await writeMemberPart(orgId, userId, index);
  else await removeMemberPart(orgId, userId);
  await rebuildOrgIndex(orgId);
}

/** Re-cuts every contributing member's part from their own index, then merges once. */
export async function refreshOrgParts(orgId: string): Promise<void> {
  const org = await readOrg(orgId);
  if (!org) return;
  const members = await readMembers(orgId);
  const live = await contributing(members, org);
  await Promise.all(
    members.map(async (m) => {
      const index = live.has(m.user_id) ? await getJson<MemoryIndex>(userIndexPath(m.user_id)) : null;
      if (index) await writeMemberPart(orgId, m.user_id, index);
      else await removeMemberPart(orgId, m.user_id);
    }),
  );
  await rebuildOrgIndex(orgId);
}

/** The merged graph, or null when there is none yet. */
export async function readOrgIndex(orgId: string): Promise<MemoryIndex | null> {
  return getJson<MemoryIndex>(orgIndexPath(orgId));
}
