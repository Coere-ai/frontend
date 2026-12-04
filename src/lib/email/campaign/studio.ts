import "server-only";

import { authSecret } from "@/lib/auth/secret";
import { supabase } from "@/lib/supabase";

import { emailSetup, fromAddress } from "../config";

import { MISSING, planNames, readPostalAddress } from "./server";

/**
 * What the Templates and Send tabs need from the server (docs/admin.md,
 * Emails): how email goes out and from which address, whether unsubscribe
 * links can be signed, the postal address, the plans, and whether the
 * campaign migration has run.
 */

export interface StudioPayload {
  migrated: boolean;
  mode: "resend" | "sink" | "off";
  from: string | null;
  missing: string[];
  canSign: boolean;
  postalAddress: string;
  plans: { id: string; name: string }[];
  /** Scheduling needs a runner the site does not have; sends start now (docs/decisions.md). */
  scheduling: false;
}

export async function loadStudio(): Promise<StudioPayload> {
  const setup = emailSetup();
  const [probe, postal, plans] = await Promise.all([supabase().from("email_templates").select("id", { head: true, count: "exact" }), readPostalAddress(), planNames()]);
  return {
    migrated: !(probe.error && MISSING.has(probe.error.code ?? "")),
    mode: setup.mode,
    from: setup.mode === "resend" ? fromAddress(setup.from) : setup.mode === "sink" ? "the local sink" : null,
    missing: setup.mode === "off" ? setup.missing : [],
    canSign: Boolean(authSecret()),
    postalAddress: postal,
    plans: Object.entries(plans).map(([id, name]) => ({ id, name })),
    scheduling: false,
  };
}
