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

/** The install id this visit carries, well formed or not: `?i=`, else `i` inside a /connect `next`. */
export function carriedInstall(query: string | null | undefined, next: string | null | undefined): string | null {
  const raw = (typeof query === "string" && query !== "" ? query : null) ?? installFromNext(next);
  return raw === "" ? null : raw;
}

export async function resolveInstall(o: {
  query: string | null | undefined;
  next: string | null | undefined;
  now: number;
  state: (id: string) => Promise<InstallState>;
}): Promise<GateAnswer> {
  const raw = carriedInstall(o.query, o.next);
  if (raw === null) return { ok: false, why: "no_install" };
  const parsed = parseInstallId(raw);
  if (!parsed) return { ok: false, why: "malformed" };
  const state = await o.state(parsed.id).catch((): InstallState => "error");
  if (state === "known") return { ok: true, id: parsed.id };
  if (state === "uninstalled") return { ok: false, why: "uninstalled" };
  // The database cannot answer (no Supabase, or before migration 14): a well formed id passes, so the gate never locks sign up out.
  if (state === "error") return { ok: true, id: parsed.id };
  return isFresh(parsed.at, o.now) ? { ok: true, id: parsed.id, fresh: true } : { ok: false, why: "stale" };
}

/** What lets a person make an account (docs/accounts.md 3.1.4). */
export type SignUpPass = "install" | "invite" | "approved";

/**
 * The server's rule for making an account: an installed Coere (the gate
 * above, the extension's own handoff), a live invite, or an admin's grant
 * (an approved access request for the email). Anything else is a request
 * for access, and makes no account. Checked when the code is sent and again
 * right before the account is made.
 */
export function signUpPass(o: { install: GateAnswer; invite: string | null; approved: boolean }): SignUpPass | null {
  if (o.install.ok) return "install";
  if (o.invite === "live") return "invite";
  if (o.approved) return "approved";
  return null;
}

/**
 * After the gate refused, the page asks the installed Coere for its install
 * id once (`coere.hello`), and only when this visit is not already the one
 * that answer led to: `h=1` marks it, so the page can never reload itself
 * twice, whatever the database says.
 */
export function mayAskHello(gate: GateAnswer, query: { h?: unknown }): boolean {
  return !gate.ok && query.h !== "1";
}

/**
 * Where the page goes once the server took the id the extension named: sign
 * up again with it, marked as that visit. Only ever called after the server
 * accepted the id, so the next visit finds it known.
 */
export function helloAddress(installId: string, next: string): string {
  return `/sign-up?i=${encodeURIComponent(installId)}&h=1&next=${encodeURIComponent(next)}`;
}

/** The line a refused visit shows, by why it was refused. */
export function refusalCopy(why: Extract<GateAnswer, { ok: false }>["why"]): { title: string; lede: string } {
  if (why === "stale") {
    return {
      title: "Open Coere to make your account",
      lede: "This sign up link is too old to check. Open Coere from the Chrome toolbar and press Sign in to get a new one. If that does not work, add Coere to Chrome again.",
    };
  }
  if (why === "uninstalled") {
    return {
      title: "Add Coere to Chrome again",
      lede: "This sign up link came from a copy of Coere that was removed. Add Coere to Chrome again, then make your account from it.",
    };
  }
  return { title: "Install Coere first", lede: "You make your account from Coere in Chrome. Once it is installed, it opens this page for you." };
}
