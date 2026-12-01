import type { SupabaseClient } from "@supabase/supabase-js";

import { CONNECT_CODE_TTL_MS, newConnectCode, sha256Hex } from "./code";

/**
 * Stores a new connect code when the person presses Connect Coere
 * (docs/accounts.md section 4, step 5). Each press wrote a row that stayed
 * for good, and nothing capped the presses, so a signed in loop could fill
 * the database. Codes past their 5 minutes can never be traded, so each new
 * code first clears every expired one, and one account makes at most
 * `CODES_PER_ACCOUNT` codes in 15 minutes, far more than any person
 * pressing the button needs. The count is the caller's `limiter`: the
 * connect action hands it the shared limiter (LIMITS["connect_code.user"]),
 * which holds across server instances. Takes the database client and the
 * limiter, so the tests hand it stand ins.
 */

export const CODES_PER_ACCOUNT = 20;

/** Counts one code for the account; true when it is over the limit. */
export interface CodeLimiter {
  hit(userId: string, now: number): boolean | Promise<boolean>;
}

export interface CodeRequest {
  userId: string;
  challenge: string;
  extensionId: string;
  deviceName: string;
}

export type StoredCode = { ok: true; code: string } | { ok: false; reason: "limited" | "unavailable" };

type Db = Pick<SupabaseClient, "from">;

export async function storeConnectCode(db: Db, r: CodeRequest, o: { limiter: CodeLimiter; now?: number }): Promise<StoredCode> {
  const now = o.now ?? Date.now();
  if (await o.limiter.hit(r.userId, now)) return { ok: false, reason: "limited" };

  const cleared = await db.from("device_codes").delete().lt("expires_at", new Date(now).toISOString());
  if (cleared.error) console.error("expired connect codes not cleared", cleared.error.code);

  const code = newConnectCode();
  const { error } = await db.from("device_codes").insert({
    code_hash: sha256Hex(code),
    user_id: r.userId,
    challenge: r.challenge,
    extension_id: r.extensionId,
    device_name: r.deviceName,
    expires_at: new Date(now + CONNECT_CODE_TTL_MS).toISOString(),
  });
  if (error) {
    console.error("connect code not stored", error.code);
    return { ok: false, reason: "unavailable" };
  }
  return { ok: true, code };
}
