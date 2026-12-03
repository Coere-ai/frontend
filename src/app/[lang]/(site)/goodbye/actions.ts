"use server";

import { headers } from "next/headers";

import { readGoodbye } from "@/lib/growth/goodbye";
import { addressOf } from "@/lib/security/address";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { supabase, supabaseConfigured } from "@/lib/supabase";

export interface GoodbyeState {
  sent: boolean;
  error: "pick" | null;
}

/**
 * The goodbye page's reason form (docs/accounts.md 17). It answers the
 * thanks either way, so it never says whether the install id was known.
 * At most 20 an hour from one address, with the page's own visits. The
 * note is shown to admins only, trimmed after 12 months, and never logged.
 */
export async function sendGoodbye(_prev: GoodbyeState, form: FormData): Promise<GoodbyeState> {
  const input = readGoodbye((name) => form.get(name));
  if (!input.ok) return input.why === "reason" ? { sent: false, error: "pick" } : { sent: true, error: null };
  if (!supabaseConfigured()) return { sent: true, error: null };
  if (!(await hitLimit("goodbye.ip", ipSubject(addressOf(await headers())))).allowed) return { sent: true, error: null };
  try {
    const { error } = await supabase().rpc("growth_install_reason", { p_install: input.installId, p_reason: input.reason, p_note: input.note });
    if (error && error.code !== "PGRST202" && error.code !== "42883") console.error("growth_install_reason failed", error.code);
  } catch {
    console.error("growth_install_reason failed");
  }
  return { sent: true, error: null };
}
