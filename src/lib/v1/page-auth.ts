import "server-only";

import { claimsUser } from "@/lib/auth/claims-user";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { accountsConfigured, sessionClient } from "@/lib/supabase/server";

import { fromThisSite } from "./cloud/door";
import { appSessionOf } from "./cloud/live";
import { readAppCookie, secretSha } from "./cloud/tickets";
import { toAccount, type Account, type AccountRow } from "./device-auth";

/**
 * The page session for the account routes the web Console's Settings and
 * Organization call (coere-v2 docs/design/v4-thin.md 3.2; docs/accounts.md
 * 8): `/account`, `/devices`, `/memory` and `/org/*`, with no bearer token.
 * A thin v4 shell's frame signs in with its `coere_app` cookie, which names
 * the account and the device the ticket came from; a tab with the site's
 * own session. As the cloud's front door does, only a request this site's
 * own pages made counts (its Origin, or `Sec-Fetch-Site: same-origin`), so
 * another site's form or script never spends the cookie. The account and
 * its limits come from `cloud_service_account`, the row the cloud's calls
 * use. A page session may do exactly what a device token may: every step
 * a token may never take still answers `web_session`.
 */

export type PageAuth = { ok: true; account: Account & { via: "page" } } | { ok: false; reason: "signed_out" | "unavailable" };

async function siteUser(): Promise<string | null> {
  if (!accountsConfigured()) return null;
  const { data, error } = await (await sessionClient()).auth.getClaims();
  return claimsUser(data, error)?.id ?? null;
}

export async function authenticatePage(req: Request): Promise<PageAuth> {
  if (!fromThisSite(req, new URL(req.url))) return { ok: false, reason: "signed_out" };
  if (!supabaseConfigured()) return { ok: false, reason: "unavailable" };
  let userId: string | null = null;
  let deviceId: string | null = null;
  const cookie = readAppCookie(req.headers.get("cookie"));
  if (cookie) {
    const session = await appSessionOf(secretSha(cookie));
    if (session === "unavailable") return { ok: false, reason: "unavailable" };
    if (session) ({ userId, deviceId } = session);
  }
  userId ??= await siteUser();
  if (!userId) return { ok: false, reason: "signed_out" };
  const { data, error } = await supabase().rpc("cloud_service_account", { p_user: userId });
  if (error) {
    console.error("cloud_service_account failed", error.code);
    return { ok: false, reason: "unavailable" };
  }
  const row = (Array.isArray(data) ? data[0] : data) as AccountRow | undefined;
  if (!row) return { ok: false, reason: "signed_out" };
  return { ok: true, account: { ...toAccount(row), deviceId, via: "page" } };
}
