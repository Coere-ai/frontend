import "server-only";

import { botFromUa } from "@/lib/analytics/bots";
import { addressOf } from "@/lib/security/address";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { supabaseConfigured } from "@/lib/supabase";

/**
 * Whether an invite or referral open may be counted: not a known bot or link
 * previewer, within the address's 60 a minute, and with a database to count
 * in. Past any of these the link still works; nothing is counted or set.
 */
export async function mayCountOpen(headers: Headers): Promise<boolean> {
  if (botFromUa(headers.get("user-agent"))) return false;
  if (!supabaseConfigured()) return false;
  return (await hitLimit("growth_open.ip", ipSubject(addressOf(headers)))).allowed;
}
