import "server-only";

import { supabase, supabaseConfigured } from "@/lib/supabase";

import { INVITE_CODE } from "./codes";
import type { InviteState } from "./invite-lock";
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

const INVITE_STATES = new Set(["live", "expired", "revoked", "used_up"]);

/**
 * What an invite code's invite is now (growth_invite_status): live,
 * expired, revoked or used up; unknown when no invite has that code;
 * missing before the migration or when the database cannot answer. The
 * invite only lock reads it (invite-lock.ts).
 */
export async function inviteState(code: string | null | undefined): Promise<InviteState | null> {
  if (!code) return null;
  if (!INVITE_CODE.test(code)) return "unknown";
  if (!supabaseConfigured()) return "missing";
  try {
    const { data, error } = await supabase().rpc("growth_invite_status", { p_code: code });
    if (error) return "missing";
    const row = Array.isArray(data) ? (data[0] as { status?: unknown } | undefined) : undefined;
    if (!row) return "unknown";
    return INVITE_STATES.has(String(row.status)) ? (row.status as InviteState) : "missing";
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

/**
 * Records the install id the extension named in its coere.hello answer
 * (docs/accounts.md 3.1.4), as growth_install_ping with reason hello, so
 * the gate finds it known. True when the id is known now, or when the
 * database cannot answer (then the gate passes any well formed id anyway).
 * False for a removed install or a write that failed.
 */
export async function vouchInstall(id: string, version: string | null): Promise<boolean> {
  const state = await installState(id);
  if (state === "known" || state === "error") return true;
  if (state === "uninstalled") return false;
  try {
    const { error } = await supabase().rpc("growth_install_ping", { p_install: id, p_version: version, p_lang: null, p_reason: "hello" });
    if (!error) return true;
    if (MISSING.has(error.code ?? "")) return true;
    console.error("growth_install_ping hello failed", error.code);
    return false;
  } catch {
    console.error("growth_install_ping hello failed");
    return false;
  }
}

/** The sign up gate for this request, against the database (sign-up-gate.ts). */
export function checkInstall(query: string | null, next: string): Promise<GateAnswer> {
  return resolveInstall({ query, next, now: Date.now(), state: installState });
}
