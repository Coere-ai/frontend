import { isFresh, parseInstallId } from "./install-id";

/**
 * The sign up gate (docs/accounts.md 3.1): the form shows only when the
 * visit carries the id of an installed Coere. This is a funnel gate, not a
 * security boundary: anyone can type a fresh UUIDv7. Email codes, one
 * account per device and the 3 a day per network limit remain the real
 * limits.
 *
 * The id comes from `?i=`, or from `i` inside `next` when `next` is a
 * /connect address, which is how the extension's connect tab reaches sign
 * up. Pure apart from `state`, so the tests hand it a stand in.
 */

export type InstallState = "known" | "uninstalled" | "unknown" | "error";

export type GateAnswer =
  | { ok: true; id: string; fresh?: true }
  | { ok: false; why: "no_install" | "malformed" | "uninstalled" | "stale" };

const SITE = "https://www.coere.ai";

/** The `i` a /connect address in `next` carries. Null for any other path. */
export function installFromNext(next: string | null | undefined): string | null {
  if (!next || typeof next !== "string" || next.length > 2048) return null;
  try {
    const url = new URL(next, SITE);
    if (url.origin !== SITE || url.pathname !== "/connect") return null;
    return url.searchParams.get("i");
  } catch {
    return null;
  }
}

export async function resolveInstall(o: {
  query: string | null | undefined;
  next: string | null | undefined;
  now: number;
  state: (id: string) => Promise<InstallState>;
}): Promise<GateAnswer> {
  const raw = (typeof o.query === "string" && o.query !== "" ? o.query : null) ?? installFromNext(o.next);
  if (raw === null || raw === "") return { ok: false, why: "no_install" };
  const parsed = parseInstallId(raw);
  if (!parsed) return { ok: false, why: "malformed" };
  const state = await o.state(parsed.id).catch((): InstallState => "error");
  if (state === "known") return { ok: true, id: parsed.id };
  if (state === "uninstalled") return { ok: false, why: "uninstalled" };
  // The database cannot answer (no Supabase, or before migration 14): a well formed id passes, so the gate never locks sign up out.
  if (state === "error") return { ok: true, id: parsed.id };
  return isFresh(parsed.at, o.now) ? { ok: true, id: parsed.id, fresh: true } : { ok: false, why: "stale" };
}
