import "server-only";

import { supabase, supabaseConfigured } from "@/lib/supabase";

import { cleanAvatarUrl } from "./avatar";

/**
 * The profile pictures of these accounts, read with the secret key beside
 * whatever read named them, so no admin function changes shape. Accounts
 * with no picture are left out. Empty before migration
 * 20261215000000_google_avatar, or when the read fails: a picture is never
 * worth a failed page.
 */
export async function avatarsFor(ids: readonly (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => typeof id === "string" && id !== ""))];
  const out = new Map<string, string>();
  if (unique.length === 0 || !supabaseConfigured()) return out;
  try {
    for (let i = 0; i < unique.length; i += 200) {
      const { data, error } = await supabase().from("profiles").select("id, avatar_url").in("id", unique.slice(i, i + 200)).not("avatar_url", "is", null);
      if (error) return out;
      for (const row of (data ?? []) as Array<{ id: string; avatar_url: unknown }>) {
        const url = cleanAvatarUrl(row.avatar_url);
        if (url) out.set(row.id, url);
      }
    }
  } catch {
    // No picture; the initials show.
  }
  return out;
}

/** One account's picture, or null. */
export async function avatarOf(id: string): Promise<string | null> {
  return (await avatarsFor([id])).get(id) ?? null;
}
