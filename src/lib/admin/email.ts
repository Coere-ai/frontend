import "server-only";

import { emailSetup, fromAddress } from "@/lib/email/config";
import { resendDomains, type DomainsAnswer } from "@/lib/email/resend";
import { supabase } from "@/lib/supabase";

import { windowStart } from "./by-day";
import { PROBLEM_STATUSES, summarizeEmail, type EmailCountRow, type EmailDayRow, type EmailKindRow, type EmailTotals } from "./email-view";

/**
 * /admin/email (docs/launch.md, Email): how the site sends email, the counts
 * over the last `days` days by status, kind and day, the newest messages,
 * the ones that bounced or failed, and the sending domains' status from
 * Resend. Never the body or the code; only who, what kind and how it went.
 * Before migration 20261203100000_email_auth runs it says so.
 */

export interface EmailMessageRow {
  id: number;
  at: string;
  kind: string;
  to: string;
  status: string;
  error: string | null;
}

export interface EmailPayload {
  days: number;
  setup: { mode: "resend" | "sink" | "off"; from: string | null; missing: string[]; webhook: boolean };
  migrated: boolean;
  totals: EmailTotals;
  byKind: EmailKindRow[];
  byDay: EmailDayRow[];
  recent: EmailMessageRow[];
  problems: EmailMessageRow[];
  domains: DomainsAnswer | { ok: false; reason: "no_key" };
}

const MISSING = new Set(["42P01", "PGRST202", "PGRST205", "42883"]);
const RECENT = 100;

function rowView(r: { id: number | string; created_at: string; kind: string; to_address: string; status: string; error: string | null }): EmailMessageRow {
  return { id: Number(r.id), at: r.created_at, kind: r.kind, to: r.to_address, status: r.status, error: r.error };
}

export async function loadEmail(days: number): Promise<EmailPayload> {
  const setup = emailSetup();
  const setupView: EmailPayload["setup"] = {
    mode: setup.mode,
    from: setup.mode === "resend" ? fromAddress(setup.from) : null,
    missing: setup.mode === "off" ? setup.missing : [],
    webhook: Boolean(process.env.RESEND_WEBHOOK_SECRET),
  };
  const db = supabase();
  const since = windowStart(days);
  const cols = "id, created_at, kind, to_address, status, error";
  const [counts, recent, problems, domains] = await Promise.all([
    db.rpc("admin_email_counts", { p_since: since }),
    db.from("email_log").select(cols).gte("created_at", since).order("created_at", { ascending: false }).limit(RECENT),
    db.from("email_log").select(cols).gte("created_at", since).in("status", [...PROBLEM_STATUSES]).order("created_at", { ascending: false }).limit(50),
    setup.mode === "resend" ? resendDomains(setup.apiKey) : Promise.resolve({ ok: false as const, reason: "no_key" as const }),
  ]);
  const missing = [counts.error, recent.error, problems.error].some((e) => e && MISSING.has(e.code ?? ""));
  if (missing) {
    const empty = summarizeEmail([]);
    return { days, setup: setupView, migrated: false, ...empty, recent: [], problems: [], domains };
  }
  for (const e of [counts.error, recent.error, problems.error]) if (e) throw new Error(`email log read failed (${e.code})`);
  const sums = summarizeEmail((counts.data ?? []) as EmailCountRow[]);
  return {
    days,
    setup: setupView,
    migrated: true,
    ...sums,
    recent: (recent.data ?? []).map(rowView),
    problems: (problems.data ?? []).map(rowView),
    domains,
  };
}
