import "server-only";

import { addressOf, ipHash } from "@/lib/security/events";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { launchCopy, type LaunchProduct } from "@/site/content/launch";

/**
 * Stores an I'm interested sign up from a coming soon page
 * (docs/accounts.md section 16) with the secret key; the table is server
 * only. A repeat of the same address and product is ignored rather than
 * refused, so it answers the same thanks and never tells a stranger whether
 * an address is already on the list.
 */

/** 5 tries a minute for each network address and each email address, held across server instances. */

export type InterestResult = "saved" | "too_many" | "unavailable";

export async function registerInterest(email: string, product: LaunchProduct, headers: Headers): Promise<InterestResult> {
  // Both are counted, so a refused try still uses up the other's budget.
  const [byAddress, byEmail] = await Promise.all([hitLimit("interest.ip", ipSubject(addressOf(headers))), hitLimit("interest.email", `email:${email}`)]);
  if (!byAddress.allowed || !byEmail.allowed) return "too_many";
  if (!supabaseConfigured()) {
    console.error("[interest] SUPABASE_URL and SUPABASE_SECRET_KEY must be set");
    return "unavailable";
  }
  try {
    const { error } = await supabase()
      .from("product_interest")
      .upsert({ email, product, source: launchCopy[product].path.slice(1), ip_hash: ipHash(headers) }, { onConflict: "email,product", ignoreDuplicates: true });
    if (!error) return "saved";
    console.error("[interest] sign up not stored", error.code);
  } catch {
    console.error("[interest] sign up not stored");
  }
  return "unavailable";
}
