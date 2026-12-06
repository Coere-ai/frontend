import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { cookies } from "next/headers";

import { shareUsageAtSignUp } from "@/lib/account/usage-choice";
import { clearGrowth, readGrowth } from "@/lib/growth/cookie";
import { installState, inviteState } from "@/lib/growth/growth-db";
import { inviteLockOn } from "@/lib/growth/invite-lock-store";
import { approvedAccess } from "@/lib/growth/approved-access";
import { applyGrowth, claimInvite, releaseInvite } from "@/lib/growth/redeem";
import { resolveInstall } from "@/lib/growth/sign-up-gate";
import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { siteConfig } from "@/lib/site";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { accountsConfigured, sessionClient } from "@/lib/supabase/server";

import { removeAccount } from "./create-account";
import { claimDeviceSignUp, currentDevice, ensureDevice, gateDeps, trustDevice } from "./device";
import { finishGoogle, usernameCandidates, type GoogleDeps, type GoogleIntent, type GoogleOutcome, type GoogleUser } from "./google-steps";
import { markSignedIn } from "./hint-cookie";
import { safeNext } from "./next-path";
import { seal, unseal } from "./seal";
import { authSecret } from "./secret";
import { checkSignUpGate, releaseSignUp, reserveSignUp } from "./sign-up-gate";

/**
 * Continue with Google (docs/accounts.md 3.1.6): Supabase Auth's Google
 * provider, shown only with GOOGLE_AUTH=1 on the server, so nothing changes
 * until the owner turns the provider on in Supabase. The button seals where
 * to go and the install id into a short cookie, Supabase keeps its PKCE
 * verifier in the session cookies, and /auth/callback trades the code and
 * runs finishGoogle (google-steps.ts).
 */

export const GOOGLE_COOKIE = "coere_google";
const LABEL = "google-intent";
const MINUTES = 10;
export const CALLBACK_PATH = "/auth/callback";

/** Lax, not strict: the trip back from Google is a navigation from another site. */
const intentOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: MINUTES * 60 };

/** Whether the Google button shows and its routes answer. */
export function googleAuthOn(): boolean {
  return process.env.GOOGLE_AUTH === "1" && accountsConfigured() && supabaseConfigured();
}

/** The origin Google sends the person back to: the request's own when the browser named it, else the site's. */
function callbackUrl(origin: string | null): string {
  const base = origin && /^https?:\/\/[^/]+$/.test(origin) ? origin : siteConfig.url;
  return `${base}${CALLBACK_PATH}`;
}

async function installOk(installId: string | null, next: string): Promise<boolean> {
  if (!installId) return false;
  return (await resolveInstall({ query: installId, next, now: Date.now(), state: installState })).ok;
}

async function liveInvite(): Promise<string | null> {
  const code = (await readGrowth().catch(() => null))?.invite?.code ?? null;
  return (await inviteState(code)) === "live" ? code : null;
}

/**
 * The sign up pass the Before User Created hook looks for (migration
 * 20261217000000_google_sign_up_hook): written only when the site's own
 * gate passed, an installed Coere or a live invite, for the address the
 * request came from. The email is not known until Google answers, so an
 * approved access request is checked by the hook itself. A pass that
 * cannot be written stops nothing here: the hook then refuses a new user,
 * and the callback gates as before.
 */
async function issueSignUpPass(intent: GoogleIntent, address: string | null): Promise<void> {
  if (!address) return;
  try {
    if (!(await installOk(intent.installId, intent.next)) && !(await liveInvite())) return;
    const { error } = await supabase().rpc("google_sign_up_pass_issue", { p_address_hash: createHash("sha256").update(address.trim()).digest("hex") });
    if (error) console.error("google sign up pass not written", error.code ?? "");
  } catch (e) {
    console.error("google sign up pass not written", e instanceof Error ? e.message : "");
  }
}

/** Seals the intent and asks Supabase for Google's address. Null when Google sign in is off or Supabase refused. */
export async function googleStart(form: FormData, origin: string | null, address: string | null = null): Promise<string | null> {
  const secret = authSecret();
  if (!googleAuthOn() || !secret) return null;
  const raw = String(form.get("installId") ?? "").trim().slice(0, 80);
  const intent: GoogleIntent = { next: safeNext(String(form.get("next") ?? "") || null), installId: raw || null };
  await ensureDevice();
  (await cookies()).set(GOOGLE_COOKIE, seal(secret, LABEL, intent, Date.now() + MINUTES * 60_000), intentOptions);
  await issueSignUpPass(intent, address);
  const { data, error } = await (await sessionClient()).auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callbackUrl(origin), skipBrowserRedirect: true, scopes: "openid email profile" },
  });
  if (error || !data?.url) {
    console.error("google sign in not started", error?.code ?? error?.status ?? "");
    return null;
  }
  return data.url;
}

async function takeIntent(): Promise<GoogleIntent> {
  const jar = await cookies();
  const secret = authSecret();
  const held = secret ? unseal<GoogleIntent>(secret, LABEL, jar.get(GOOGLE_COOKIE)?.value) : null;
  jar.set(GOOGLE_COOKIE, "", { ...intentOptions, maxAge: 0 });
  return { next: safeNext(held?.next ?? null), installId: held?.installId ?? null };
}

/** Writes the profile, leaving out avatar_url when its migration has not run. */
async function updateProfile(userId: string, fields: Record<string, unknown>, onlyWithoutUsername = false) {
  const write = (f: Record<string, unknown>) => {
    const q = supabase().from("profiles").update({ ...f, updated_at: new Date().toISOString() }).eq("id", userId);
    return onlyWithoutUsername ? q.is("username", null).select("id") : q.select("id");
  };
  const first = await write(fields);
  if (first.error?.code !== "42703" || !("avatar_url" in fields)) return first;
  const rest = { ...fields };
  delete rest.avatar_url;
  return write(rest);
}

/** Gives the new profile a free username, trying a few. */
async function nameAccount(userId: string, fields: Record<string, unknown>, name: string, email: string): Promise<boolean> {
  for (const username of usernameCandidates(name, email)) {
    const { data, error } = await updateProfile(userId, { ...fields, username }, true);
    if (!error && (data ?? []).length === 1) return true;
    if (error && error.code !== "23505") return false;
  }
  return false;
}

function liveDeps(headers: Headers): GoogleDeps {
  const address = addressOf(headers);
  return {
    async username(userId) {
      const { data } = await supabase().from("profiles").select("username").eq("id", userId).maybeSingle();
      return ((data as { username?: string | null } | null)?.username ?? null) || null;
    },
    async emailHeldByOther(email, userId) {
      const { data } = await supabase().from("profiles").select("id").eq("email", email).neq("id", userId).limit(1);
      return (data ?? []).length > 0;
    },
    installOk,
    liveInvite,
    approved: (email) => approvedAccess(email),
    inviteOnly: () => inviteLockOn(),
    removeUser: (userId) => removeAccount(userId),
    async endSession() {
      await (await sessionClient()).auth.signOut({ scope: "local" }).catch(() => undefined);
    },
    async makeAccount(a) {
      const deviceId = await currentDevice();
      const gate = await checkSignUpGate(gateDeps, deviceId, address);
      if (!gate.ok) return { ok: false, reason: gate.reason };
      if (!(await reserveSignUp(gateDeps, address))) return { ok: false, reason: "address_day" };
      const locked = await inviteLockOn();
      let hold: string | null = null;
      const undo = async () => {
        await releaseSignUp(gateDeps, address);
        if (hold) await releaseInvite(hold);
      };
      if ((locked || a.pass === "invite") && a.invite) {
        const key = randomUUID();
        const claim = await claimInvite(a.invite, key);
        if (claim === "claimed") hold = key;
        else if (claim !== "missing") {
          await undo();
          return { ok: false, reason: claim === "error" ? "failed" : "invite_only" };
        }
      }
      const fields: Record<string, unknown> = { display_name: a.name.slice(0, 80) || null, avatar_url: a.avatarUrl };
      if (!shareUsageAtSignUp(headers)) fields.share_usage = false;
      if (!(await nameAccount(a.userId, fields, a.name, a.email)) || !(await claimDeviceSignUp(deviceId as string, a.userId, gate.deviceLifted).catch(() => false))) {
        await undo();
        return { ok: false, reason: "failed" };
      }
      const outcome = await applyGrowth(a.userId, { installId: a.installId, invite: a.invite, ref: (await readGrowth().catch(() => null))?.ref?.code ?? null, utm: null, hold }, deviceId, headers);
      if ((locked || a.pass === "invite") && a.invite && outcome?.invite !== "redeemed") {
        await undo();
        return { ok: false, reason: outcome ? "invite_only" : "failed" };
      }
      await clearGrowth().catch(() => undefined);
      await logSecurityEvent("sign_up", { userId: a.userId, headers, route: CALLBACK_PATH });
      return { ok: true };
    },
    async signedIn(userId, avatarUrl) {
      if (avatarUrl) await updateProfile(userId, { avatar_url: avatarUrl });
      const deviceId = await ensureDevice();
      // Google just proved the email, as the new device code would.
      if (deviceId) await trustDevice(userId, deviceId).catch(() => undefined);
      await markSignedIn();
      await logSecurityEvent("sign_in", { userId, headers, route: CALLBACK_PATH });
    },
  };
}

/** Trades Google's code for a session and decides what it signs in to. */
export async function googleCallback(code: string | null, headers: Headers): Promise<GoogleOutcome> {
  const intent = await takeIntent();
  if (!code || !googleAuthOn()) return { kind: "refused", reason: "failed" };
  const client = await sessionClient();
  const { data, error } = await client.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    console.error("google code not traded", error?.code ?? error?.status ?? "");
    return { kind: "refused", reason: "failed" };
  }
  const u = data.user;
  const user: GoogleUser = { id: u.id, email: u.email ?? null, identities: u.identities ?? [], meta: (u.user_metadata ?? {}) as Record<string, unknown> };
  const deps = liveDeps(headers);
  try {
    return await finishGoogle(deps, user, intent);
  } catch (e) {
    console.error("google sign in not finished", e instanceof Error ? e.message : "");
    await deps.endSession();
    // A user made just now that never became an account does not stay.
    const made = user.identities.some((i) => i.provider !== "google") || (await deps.username(u.id).catch(() => "unknown")) !== null;
    if (!made) await removeAccount(u.id);
    return { kind: "refused", reason: "failed" };
  }
}
