import "server-only";

import { supabase, supabaseConfigured } from "@/lib/supabase";
import { logSecurityEventAfter } from "@/lib/security/events";

import { emailSetup } from "./config";
import { sendWithResend } from "./resend";
import { sinkEmail } from "./sink";
import type { EmailKind, EmailMessage } from "./templates";

/**
 * Sends one email and logs it in email_log (migration
 * 20261203100000_email_auth) with its status, for the admin Email page.
 * The log holds the address, the kind and the status, never the body or
 * the code. Before the migration runs the email still goes; only the log
 * row is missing. Never throws.
 */

export type SendResult = { ok: true } | { ok: false; reason: "not_set_up" | "failed" };

async function logRow(kind: EmailKind, to: string, userId: string | null, subject: string | null): Promise<number | null> {
  if (!supabaseConfigured()) return null;
  try {
    // The subject column comes with migration 20261211000000_admin_round; only the kinds of that migration send it.
    const row = { kind, to_address: to, user_id: userId, ...(subject ? { subject: subject.slice(0, 200) } : {}) };
    const { data, error } = await supabase().from("email_log").insert(row).select("id").maybeSingle<{ id: number }>();
    return error ? null : (data?.id ?? null);
  } catch {
    return null;
  }
}

async function setRow(id: number | null, patch: { status: "sent" | "failed"; provider_id?: string | null; error?: string | null; sent_at?: string; failed_at?: string }): Promise<void> {
  if (id === null) return;
  try {
    await supabase().from("email_log").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  } catch {
    // The email went or failed either way; only the log row is behind.
  }
}

export async function sendEmail(o: { kind: EmailKind; to: string; userId?: string | null; message: EmailMessage; idempotencyKey?: string; headers?: Record<string, string> }): Promise<SendResult> {
  const setup = emailSetup();
  if (setup.mode === "off") {
    console.error("[email] not set up; missing", setup.missing.join(", "));
    return { ok: false, reason: "not_set_up" };
  }
  const timed = o.kind === "campaign_check";
  const row = await logRow(o.kind, o.to, o.userId ?? null, timed ? o.message.subject : null);
  const at = (k: "sent_at" | "failed_at") => (timed ? { [k]: new Date().toISOString() } : {});
  if (setup.mode === "sink") {
    try {
      await sinkEmail(o.to, o.kind, o.message);
      await setRow(row, { status: "sent", ...at("sent_at") });
      return { ok: true };
    } catch {
      await setRow(row, { status: "failed", error: "sink" });
      return { ok: false, reason: "failed" };
    }
  }
  const sent = await sendWithResend({ apiKey: setup.apiKey, from: setup.from, to: o.to, message: o.message, idempotencyKey: o.idempotencyKey, headers: o.headers });
  if (sent.ok) {
    await setRow(row, { status: "sent", provider_id: sent.id, ...at("sent_at") });
    return { ok: true };
  }
  console.error("[email] not sent", o.kind, sent.error);
  await setRow(row, { status: "failed", error: sent.error, ...at("failed_at") });
  logSecurityEventAfter("email_failed", { userId: o.userId ?? null, reason: `Resend refused: ${sent.error}`.slice(0, 200) });
  return { ok: false, reason: "failed" };
}
