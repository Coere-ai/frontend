/**
 * Tokens saved is a feature count. A member who turned usage statistics
 * off has objected to their feature counts being used, so the
 * organization pages show none for them, as the admin pages do: 0, and
 * shareUsage false so the admin page can say they do not share. A profile
 * read before migration 20261126100000_activity has no choice, so it
 * shares.
 */
export function memberTokensSaved(saved: number, shareUsage: boolean | null | undefined): { tokensSaved: number; shareUsage: boolean } {
  const shares = shareUsage !== false;
  return { tokensSaved: shares ? saved : 0, shareUsage: shares };
}

/**
 * The organization's tokens saved. org_totals adds every member's counts,
 * a member who stopped sharing included up to their choice, so beside the
 * members' own values it gave the hidden count back: the total less the
 * members who share (c-W3FU-2). While any member does not share, the total
 * is the sum of the values shown. While everyone shares it stays the
 * organization's own, which counts only what was saved while a member.
 */
export function orgTokensSaved(orgTotal: number, members: ReadonlyArray<{ tokensSaved: number; shareUsage: boolean }>): number {
  return members.every((m) => m.shareUsage) ? orgTotal : members.reduce((sum, m) => sum + m.tokensSaved, 0);
}

/**
 * What a member of the organization reads: each member's tokens saved and
 * the total, with no member's usage statistics choice in it. The choice is
 * the member's own, so it never reaches a colleague (s-W3F-SEC-2); a 0
 * reads the same as a member who saved nothing.
 */
export function memberFacingTokens<T extends { tokensSaved: number; shareUsage: boolean }>(
  orgTotal: number,
  members: readonly T[],
): { total: number; members: Array<Omit<T, "shareUsage">> } {
  return {
    total: orgTokensSaved(orgTotal, members),
    members: members.map((m) => {
      const { shareUsage, ...rest } = m;
      void shareUsage;
      return rest;
    }),
  };
}
