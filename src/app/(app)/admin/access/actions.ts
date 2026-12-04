"use server";

import { headers } from "next/headers";

import { createInvite } from "@/app/(app)/admin/custom/actions";
import { approveRequests, decidedNotice, declineRequests, type DecideDeps, type PendingRequest } from "@/lib/admin/access-approve";
import { adminAction, check, refused, type AdminResult } from "@/lib/admin/action";
import { DECIDED_BY, readIds, type DecidedBy } from "@/lib/admin/requests-rows";
import { sendEmail } from "@/lib/email/send";
import { ipHash } from "@/lib/security/events";
import { supabase } from "@/lib/supabase";

/**
 * Approve or decline access requests on /admin/access, in the terminal
 * (`access approve <email>`) and from the assistant's Allow card
 * (docs/admin.md, Requests). Each checks the admin session and the admin
 * write limit (adminAction), takes at most 25 at once, and logs an error's
 * code only. An approval makes the invite through the Custom page's own
 * createInvite, which checks the session again.
 */

const via = (raw: unknown): DecidedBy => ((DECIDED_BY as readonly string[]).includes(String(raw)) ? (raw as DecidedBy) : "panel");
const PICK = "Pick 1 to 25 requests.";

function realDeps(): DecideDeps {
  const db = supabase();
  return {
    now: () => Date.now(),
    async load(ids) {
      const { data, error } = await db.from("access_requests").select("id, name, email, company, status, invite_id").in("id", ids);
      check(error, "access_requests read");
      return (data ?? []).map((r): PendingRequest => ({ id: Number(r.id), name: String(r.name), email: String(r.email), company: r.company ?? null, status: r.status, inviteId: r.invite_id === null ? null : Number(r.invite_id) }));
    },
    async invite(id) {
      const { data, error } = await db.from("growth_invites").select("id, code, expires_at, revoked_at, uses, max_uses").eq("id", id).maybeSingle();
      check(error, "growth_invites read");
      return data ? { id: Number(data.id), code: String(data.code), expiresAt: String(data.expires_at), revokedAt: data.revoked_at ?? null, uses: Number(data.uses), maxUses: Number(data.max_uses) } : null;
    },
    async createInvite(o) {
      const form = new FormData();
      form.set("name", o.name);
      if (o.company) form.set("company", o.company);
      form.set("plan", "premium");
      form.set("duration", o.months ? "months" : "forever");
      if (o.months) form.set("months", String(o.months));
      form.set("linkDays", "30");
      form.set("maxUses", "1");
      form.set("lang", "en");
      form.set("adminNote", `From access request ${o.requestId}.`);
      const made = await createInvite(form);
      if (!made.ok) return { ok: false, error: made.error };
      if (!made.link || !made.id) return { ok: false, error: "The invite was made without a link. Copy it from Custom." };
      return { ok: true, id: Number(made.id), link: made.link };
    },
    async mark(id, patch) {
      const { data, error } = await db.from("access_requests").update(patch).eq("id", id).select("id");
      if (error) console.error("[admin] access_requests update failed:", error.code ?? "unknown");
      return !error && Boolean(data?.length);
    },
    async send(kind, to, message) {
      return (await sendEmail({ kind, to, message })).ok;
    },
  };
}

/** Approves each request: a personal Coere Premium invite and the approval email. `months` blank is free for good. */
export async function approveAccess(rawIds: number[], o: { months?: number | null; via?: string } = {}): Promise<AdminResult> {
  return adminAction("approveAccess", async () => {
    const ids = readIds(rawIds);
    if (!ids) return refused(PICK);
    const months = o.months === null || o.months === undefined ? null : Number(o.months);
    if (months !== null && (!Number.isSafeInteger(months) || months < 1 || months > 36)) return refused("Give 1 to 36 months, or leave it free for good.");
    const d = await approveRequests(realDeps(), ids, { months, by: via(o.via), ipHash: ipHash(await headers()) });
    return d.done ? { ok: true, notice: decidedNotice("Approved", d, true) } : refused(decidedNotice("Approved", d, true));
  });
}

/** Declines each request. Sends nothing unless `email` is true. */
export async function declineAccess(rawIds: number[], o: { email?: boolean; via?: string } = {}): Promise<AdminResult> {
  return adminAction("declineAccess", async () => {
    const ids = readIds(rawIds);
    if (!ids) return refused(PICK);
    const email = o.email === true;
    const d = await declineRequests(realDeps(), ids, { email, by: via(o.via), ipHash: ipHash(await headers()) });
    return d.done ? { ok: true, notice: decidedNotice("Declined", d, email) } : refused(decidedNotice("Declined", d, email));
  });
}
