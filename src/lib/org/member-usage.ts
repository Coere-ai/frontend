/**
 * Tokens saved is a feature count. A member who turned usage statistics
 * off has objected to their feature counts being used, so the
 * organization pages show none for them, as the admin pages do: 0, and
 * shareUsage false so a page can say they do not share. A profile read
 * before migration 20261126100000_activity has no choice, so it shares.
 */
export function memberTokensSaved(saved: number, shareUsage: boolean | null | undefined): { tokensSaved: number; shareUsage: boolean } {
  const shares = shareUsage !== false;
  return { tokensSaved: shares ? saved : 0, shareUsage: shares };
}
