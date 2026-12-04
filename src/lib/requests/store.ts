import "server-only";

import { randomBytes } from "node:crypto";

import { after } from "next/server";

import { sendEmail } from "@/lib/email/send";
import { addressOf, ipHash } from "@/lib/security/events";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { limitSecret } from "@/lib/security/limit-core";
import { supabase, supabaseConfigured } from "@/lib/supabase";

import { readEmail } from "./fields";
import type { SubmitDeps, Write } from "./submit";

/**
 * The real database, bucket, limiter and email behind the public request
 * forms (submit.ts). Every write uses the server's secret key: the tables
 * and the bucket have Row Level Security on and no policy. A failure logs
 * the error's code only, never what was typed.
 */

export const RESUME_BUCKET = "resumes";

/** ADMIN_NOTIFY_EMAIL when it is set to one address; otherwise no notice is sent. */
export function adminNotifyEmail(env: Record<string, string | undefined> = process.env): string | null {
  return readEmail(env.ADMIN_NOTIFY_EMAIL ?? "");
}

function logged(what: string, error: { code?: string } | null): Write {
  if (!error) return "ok";
  console.error(`[requests] ${what} not stored`, error.code ?? "unknown");
  return "failed";
}

export function realSubmitDeps(headers: Headers): SubmitDeps {
  const db = () => (supabaseConfigured() ? supabase() : null);
  return {
    now: () => Date.now(),
    secret: limitSecret(),
    ipSubject: ipSubject(addressOf(headers)),
    ipHash: ipHash(headers),
    limit: async (name, subject) => (await hitLimit(name, subject)).allowed,
    async insertContact(r) {
      const c = db();
      if (!c) return logged("contact request", { code: "not_configured" });
      const { error } = await c.from("contact_requests").insert({ name: r.name, email: r.email, company: r.company, topic: r.topic, message: r.message, ip_hash: r.ipHash });
      return logged("contact request", error);
    },
    async addAccess(r) {
      const c = db();
      if (!c) {
        logged("access request", { code: "not_configured" });
        return "failed";
      }
      const { data, error } = await c.rpc("access_request_add", { p_name: r.name, p_email: r.email, p_company: r.company, p_use_case: r.useCase, p_ip_hash: r.ipHash });
      if (logged("access request", error) !== "ok") return "failed";
      return data === "exists" ? "exists" : "added";
    },
    async upload(path, bytes, mime) {
      const c = db();
      if (!c) return logged("resume", { code: "not_configured" });
      const { error } = await c.storage.from(RESUME_BUCKET).upload(path, bytes, { contentType: mime, upsert: false, cacheControl: "0" });
      return logged("resume", error ? { code: (error as { statusCode?: string }).statusCode ?? error.name } : null);
    },
    async removeUpload(path) {
      const c = db();
      if (!c) return;
      // A file left behind is listed by requests_upkeep and removed within the hour.
      await c.storage.from(RESUME_BUCKET).remove([path]).catch(() => undefined);
    },
    async insertApplication(r) {
      const c = db();
      if (!c) return logged("application", { code: "not_configured" });
      const { error } = await c.from("job_applications").insert({
        role: r.role,
        name: r.name,
        email: r.email,
        link: r.link,
        why: r.why,
        resume_path: r.path,
        resume_type: r.mime,
        resume_bytes: r.bytes,
        consent_at: new Date().toISOString(),
        ip_hash: r.ipHash,
      });
      return logged("application", error);
    },
    send(kind, to, message) {
      // After the answer, so the form never waits on Resend.
      after(() => sendEmail({ kind, to, message }).then(() => undefined));
    },
    adminEmail: adminNotifyEmail(),
    randomHex: () => randomBytes(16).toString("hex"),
  };
}
