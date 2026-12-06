/**
 * Profile pictures (docs/accounts.md 3.1.6). Coere keeps only the address of
 * the picture Google gives at a Google sign in, in profiles.avatar_url, and
 * shows it only from Google's own picture host, which the pages' image
 * policy allows. Anything else reads as no picture, and the initials show.
 */

/** The one host a stored picture may come from. */
export const AVATAR_HOST = "lh3.googleusercontent.com";

const MAX_URL = 1000;

/** A picture address fit to store and show, or null. */
export function cleanAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_URL) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.hostname !== AVATAR_HOST || url.username || url.password || url.port) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** The picture Google put in the user's metadata at sign in: `avatar_url`, else `picture`. */
export function googleAvatar(meta: Record<string, unknown> | null | undefined): string | null {
  return cleanAvatarUrl(meta?.avatar_url) ?? cleanAvatarUrl(meta?.picture);
}

/** Up to two letters for the fallback circle: the first letters of the first two words, else of the name. */
export function initialsOf(name: string | null | undefined): string {
  const words = (name ?? "")
    .split(/[\s._@-]+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
  if (words.length === 0) return "?";
  const letters = words.length > 1 ? [words[0][0], words[1][0]] : [...words[0]].slice(0, 2);
  return letters.join("").toUpperCase();
}
