"use server";

import { cookies, headers } from "next/headers";

import { getUser } from "@/lib/auth/user";
import { cleanDeviceName } from "@/lib/connect/device-name";
import { forgetConnectIntent } from "@/lib/connect/intent-cookie";
import { checkConnectParams } from "@/lib/connect/params";
import { storeConnectCode } from "@/lib/connect/store-code";
import { hitLimit, userSubject } from "@/lib/security/limit";
import { ipHash, logSecurityEvent } from "@/lib/security/events";
import { securityOnce } from "@/lib/security/once";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { EXTENSION_COOKIE, readableCookieOptions } from "@/lib/supabase/cookie-options";

export type ConnectResult = { ok: true; code: string } | { ok: false; reason: "signed_out" | "refused" | "unavailable" };

/**
 * Makes the one time connect code when the person presses Connect Coere, or
 * when the page connects by itself because Coere in this browser said the
 * request is its own (docs/accounts.md section 4, steps 4 and 5). Either way
 * the same checks run here. The page's check is not trusted: the
 * session and the address are checked again here. Only the code's hash is
 * stored; the code itself goes back to this page alone, which hands it to
 * the extension. A refusal is logged once a minute per address, as the
 * page logs a bad link, since anyone signed in can call this in a loop.
 */
export async function connectExtension(input: { ext: string; state: string; challenge: string; deviceName: string; i?: string | null }): Promise<ConnectResult> {
  const user = await getUser();
  if (!user) return { ok: false, reason: "signed_out" };

  const checked = checkConnectParams(
    { ext: input.ext, state: input.state, challenge: input.challenge, i: input.i ?? undefined },
    { extensionIds: process.env.COERE_EXTENSION_IDS, production: process.env.NODE_ENV === "production" },
  );
  if (!checked.ok) {
    const head = await headers();
    if (securityOnce.firstIn(`connect_refused:${ipHash(head) ?? "unknown"}`, 60_000)) await logSecurityEvent("connect_refused", { userId: user.id, headers: head });
    return { ok: false, reason: "refused" };
  }
  if (!supabaseConfigured()) return { ok: false, reason: "unavailable" };

  const stored = await storeConnectCode(supabase(), {
    userId: user.id,
    challenge: checked.params.challenge,
    extensionId: checked.params.ext,
    deviceName: cleanDeviceName(input.deviceName),
  }, { limiter: { hit: async (userId) => !(await hitLimit("connect_code.user", userSubject(userId))).allowed } });
  if (!stored.ok) return { ok: false, reason: "unavailable" };

  (await cookies()).set(EXTENSION_COOKIE, checked.params.ext, readableCookieOptions);
  await forgetConnectIntent();
  if (checked.params.i) await linkInstall(checked.params.i, user.id);
  return { ok: true, code: stored.code };
}

/** Links the install this connect came from to the account. Never fails the connect; logs an error's code only. */
async function linkInstall(installId: string, userId: string): Promise<void> {
  try {
    const { error } = await supabase().rpc("growth_install_link", { p_install: installId, p_user: userId });
    if (error && error.code !== "PGRST202" && error.code !== "42883") console.error("growth_install_link failed", error.code);
  } catch {
    console.error("growth_install_link failed");
  }
}
