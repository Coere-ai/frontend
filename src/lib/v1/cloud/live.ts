import "server-only";

import { after } from "next/server";

import { claimsUser } from "@/lib/auth/claims-user";
import { ipHash, logSecurityEvent, logSecurityEventAfter } from "@/lib/security/events";
import { hitLimit } from "@/lib/security/limit";
import { securityOnce } from "@/lib/security/once";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { accountsConfigured, sessionClient } from "@/lib/supabase/server";

import { authenticateDevice, toAccount, type Account, type AccountRow } from "../device-auth";
import { deviceLimiter } from "../limiter";
import { parseServiceSecret } from "../service-auth";
import { doorFaultLine, HOP_HEADER, type DoorDeps, type DoorFault } from "./door";
import { cloudFetch, cloudTarget } from "./inproc";
import { CLOUD_ROUTES } from "./routes";
import { createRulesCache, type RulesLoad } from "./rules-cache";
import { readAppCookie, secretSha } from "./tickets";

/**
 * The front door's real parts (door.ts): the database through the site's
 * Supabase client and its functions of migration 17, the shared limiter,
 * the per device lanes, the security log, and fetch to apps/cloud.
 */

async function loadRules(): Promise<RulesLoad> {
  const origin = cloudTarget();
  if (!origin) return { status: "none" };
  const res = await cloudFetch(`${origin}${CLOUD_ROUTES.rules.path}`, {
    headers: { [HOP_HEADER]: "1" },
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(2_000),
  });
  if (res.status === 404) return { status: "none" };
  if (!res.ok) return { status: "error" };
  return { status: "ok", text: await res.text() };
}

/** The rules this instance holds, shared by every request it serves. */
export const rulesCache = createRulesCache({ load: loadRules });

type Rpc = { data: unknown; error: { code?: string } | null };

const firstRow = <T>(data: unknown): T | undefined => (Array.isArray(data) ? data[0] : data) as T | undefined;

async function rpc(fn: string, args: Record<string, unknown>): Promise<Rpc | null> {
  if (!supabaseConfigured()) return null;
  const answer = (await supabase().rpc(fn, args)) as Rpc;
  if (answer.error) console.error(`${fn} failed`, answer.error.code);
  return answer.error ? null : answer;
}

/** The words of a frame_session event: what happened, never the address. */
export const FRAME_SESSION_REASON = "Second frame session for a device from a new address";

/** cloud_frame_session_note, then the event when it answers true. Runs after the answer is sent. */
function frameSession(sessionSha: string, userId: string, headers: Headers): void {
  const run = async () => {
    const answer = await rpc("cloud_frame_session_note", { p_session_sha: sessionSha, p_ip_hash: ipHash(headers) });
    if (answer?.data === true) await logSecurityEvent("frame_session", { userId, headers, route: "/api/v1/cloud/app/session", reason: FRAME_SESSION_REASON });
  };
  try {
    after(run);
  } catch {
    void run();
  }
}

async function account(userId: string): Promise<Account | null | "unavailable"> {
  const answer = await rpc("cloud_service_account", { p_user: userId });
  if (!answer) return "unavailable";
  const row = firstRow<AccountRow>(answer.data);
  return row ? toAccount(row) : null;
}

type SessionRow = { user_id: string; device_id: string; expires_at: string };

/** The frame session a `coere_app` cookie names, for the cloud's front door and the page hosts (Phase 2). */
export async function appSessionOf(sha: string): Promise<{ userId: string; deviceId: string } | null | "unavailable"> {
  const answer = await rpc("cloud_app_session", { p_session_sha: sha });
  if (!answer) return "unavailable";
  const row = firstRow<SessionRow>(answer.data);
  return row ? { userId: row.user_id, deviceId: row.device_id } : null;
}

/** The account a Cookie header's `coere_app` signs in, or null. For a page framed by the extension (3.3). */
export async function appSessionUser(cookieHeader: string | null): Promise<{ userId: string; deviceId: string } | null> {
  const cookie = readAppCookie(cookieHeader);
  if (!cookie) return null;
  const session = await appSessionOf(secretSha(cookie));
  return session === "unavailable" ? null : session;
}

/**
 * The site's own signed in person, by the access token's checked signature
 * (`getClaims`, as requireFramingUser does), so a page's many calls do not
 * each ask Supabase Auth. Null when signed out.
 */
async function sessionUser(): Promise<string | null> {
  if (!accountsConfigured()) return null;
  const { data, error } = await (await sessionClient()).auth.getClaims();
  return claimsUser(data, error)?.id ?? null;
}

function fault(kind: DoorFault, detail?: string): void {
  if (securityOnce.firstIn(`cloud_fault:${kind}`, 60_000)) console.error(doorFaultLine(kind, detail));
}

export function liveDoorDeps(): DoorDeps {
  return {
    now: Date.now,
    rules: () => rulesCache.get(),
    device: authenticateDevice,
    account,
    appSession: appSessionOf,
    sessionUser,
    async issueTicket(deviceId, sha) {
      const answer = await rpc("cloud_issue_ticket", { p_device: deviceId, p_ticket_sha: sha });
      if (!answer) return "unavailable";
      return typeof answer.data === "string" ? answer.data : null;
    },
    async redeemTicket(ticketSha, sessionSha) {
      const answer = await rpc("cloud_redeem_ticket", { p_ticket_sha: ticketSha, p_session_sha: sessionSha });
      if (!answer) return "unavailable";
      const row = firstRow<SessionRow>(answer.data);
      return row ? { userId: row.user_id, deviceId: row.device_id, expiresAt: row.expires_at } : null;
    },
    shared: hitLimit,
    lane: (key, limit) => deviceLimiter.hit(key, limit),
    // apps/cloud in this process when it is vendored here, else COERE_CLOUD_ORIGIN (inproc.ts).
    upstream: (url, init) => cloudFetch(url, init),
    cloudOrigin: cloudTarget(),
    secret: parseServiceSecret(process.env.COERE_SERVICE_SECRET),
    note(key, kind, o) {
      if (securityOnce.firstIn(key, 60_000)) logSecurityEventAfter(kind, o);
    },
    frameSession,
    fault,
  };
}
