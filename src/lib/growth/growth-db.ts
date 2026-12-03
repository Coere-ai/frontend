import "server-only";

import { supabase, supabaseConfigured } from "@/lib/supabase";

import { resolveInstall, type GateAnswer, type InstallState } from "./sign-up-gate";

/**
 * The few growth reads and writes the sign up steps make, each through the
 * server's key. Every one survives a database that cannot answer, and a
 * site from before migration 20261210000000_growth (PGRST202): the sign up
 * never fails for growth's sake.
 */

const MISSING = new Set(["PGRST202", "42883"]);

/** What the site knows of an install id; "error" when the database cannot answer. */
export async function installState(id: string): Promise<InstallState> {
  if (!supabaseConfigured()) return "error";
  try {
    const { data, error } = await supabase().rpc("growth_install_state", { p_install: id });
    if (error) return "error";
    return data === "known" || data === "uninstalled" || data === "unknown" ? data : "error";
  } catch {
    return "error";
  }
}

export type CodeKind = "invite_live" | "invite_ended" | "referral" | "unknown" | "missing";

/** What a typed code names; "missing" before the migration or when the database cannot answer. */
export async function codeKind(code: string): Promise<CodeKind> {
  if (!supabaseConfigured()) return "missing";
  try {
    const { data, error } = await supabase().rpc("growth_code_kind", { p_code: code });
    if (error) return "missing";
    return data === "invite_live" || data === "invite_ended" || data === "referral" || data === "unknown" ? data : "missing";
  } catch {
    return "missing";
  }
}

export type GrowthEventKind = "signup_gate_shown" | "signup_started";

/** Writes one growth event that names no account. Never throws; logs an error's code only. */
export async function noteGrowthEvent(kind: GrowthEventKind, reason: string | null = null): Promise<void> {
  if (!supabaseConfigured()) return;
  try {
    const { error } = await supabase().rpc("growth_event", { p_kind: kind, p_user: null, p_invite: null, p_referral: null, p_install: null, p_reason: reason });
    if (error && !MISSING.has(error.code ?? "")) console.error("growth event not stored", kind, error.code);
  } catch {
    console.error("growth event not stored", kind);
  }
}

/** The sign up gate for this request, against the database (sign-up-gate.ts). */
export function checkInstall(query: string | null, next: string): Promise<GateAnswer> {
  return resolveInstall({ query, next, now: Date.now(), state: installState });
}
