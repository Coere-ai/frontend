import { contributes, effectiveAccess } from "@/lib/org/access";

/**
 * Who contributes to an organization's graph (docs/accounts.md 14.2): a
 * member whose Share my memory is on, whose access lets them contribute,
 * and whose own memory backup is on. The last matters because turning the
 * backup off promises that nothing of the person's memory stays on
 * coere.ai: a commit that raced the switch could otherwise write their
 * part back, and every later merge would keep it. Pure, so the tests pin it.
 */

export interface LiveMemberRow {
  user_id: string;
  access: unknown;
  share_memory: boolean;
}

export interface LiveOrgRow {
  default_access: unknown;
}

/** The ids of the members who contribute, given whose backup is on. */
export function liveMemberIds(members: readonly LiveMemberRow[], org: LiveOrgRow, backupOn: ReadonlySet<string>): Set<string> {
  return new Set(
    members
      .filter((m) => backupOn.has(m.user_id) && contributes(m.share_memory, effectiveAccess(m.access, org.default_access)))
      .map((m) => m.user_id),
  );
}
