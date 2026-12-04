/**
 * Approving and declining access requests (docs/admin.md, Requests), with
 * the database, the invite maker and the email handed in, so the tests
 * drive each path with stand ins.
 *
 * Approve, for each request:
 *   1. Its invite: the one an earlier approval made, when it still works
 *      (not revoked, not expired, a use left), else a new personal Coere
 *      Premium invite made through the Custom page's createInvite with the
 *      request's name and company: the link works 30 days for one account,
 *      and the plan is free for good unless the admin picked months.
 *   2. The row: approved, when, from where (panel, terminal or assistant),
 *      the admin's address hash, and the invite.
 *   3. The approval email with the link (classic.ts), logged in email_log
 *      as access_approved; emailed_at once it went.
 * Decline marks the rows and sends nothing, unless the admin ticked the
 * short decline email.
 */

import { accessApprovedEmail, accessDeclinedEmail } from "@/lib/email/classic";
import type { EmailMessage } from "@/lib/email/templates";

import { inviteLink } from "./invite-rows";
import { inviteLive, type DecidedBy, type InviteState } from "./requests-rows";

export interface PendingRequest {
  id: number;
  name: string;
  email: string;
  company: string | null;
  status: "pending" | "approved" | "declined";
  inviteId: number | null;
}

export type Made = { ok: true; id: number; link: string } | { ok: false; error: string };

export interface DecideDeps {
  now(): number;
  load(ids: number[]): Promise<PendingRequest[]>;
  invite(id: number): Promise<InviteState | null>;
  createInvite(o: { requestId: number; name: string; company: string | null; months: number | null }): Promise<Made>;
  mark(id: number, patch: Record<string, unknown>): Promise<boolean>;
  /** Sends and logs one email; true when it went. */
  send(kind: "access_approved" | "access_declined", to: string, message: EmailMessage): Promise<boolean>;
}

export interface Decided {
  done: number;
  emailed: number;
  /** One short line per request that did not go through, naming it. */
  problems: string[];
}

export const LINK_DAYS = 30;

export async function approveRequests(deps: DecideDeps, ids: number[], o: { months: number | null; by: DecidedBy; ipHash: string | null }): Promise<Decided> {
  const out: Decided = { done: 0, emailed: 0, problems: [] };
  const found = await deps.load(ids);
  for (const id of ids) {
    const r = found.find((x) => x.id === id);
    if (!r) {
      out.problems.push(`Request ${id} is gone.`);
      continue;
    }
    let link: string | null = null;
    let inviteId = r.inviteId;
    if (inviteId !== null) {
      const live = await deps.invite(inviteId);
      if (live && inviteLive(live, deps.now())) link = inviteLink(live.code);
    }
    if (!link) {
      const made = await deps.createInvite({ requestId: r.id, name: r.name, company: r.company, months: o.months });
      if (!made.ok) {
        out.problems.push(`${r.name}: ${made.error}`);
        continue;
      }
      link = made.link;
      inviteId = made.id;
    }
    const at = new Date(deps.now()).toISOString();
    if (!(await deps.mark(r.id, { status: "approved", decided_at: at, decided_by: o.by, decided_ip_hash: o.ipHash, invite_id: inviteId, updated_at: at }))) {
      out.problems.push(`${r.name}: the request could not be saved.`);
      continue;
    }
    out.done++;
    if (await deps.send("access_approved", r.email, accessApprovedEmail(link, LINK_DAYS))) {
      out.emailed++;
      await deps.mark(r.id, { emailed_at: new Date(deps.now()).toISOString() });
    } else {
      out.problems.push(`${r.name}: approved, but the email did not go. Copy the invite from Custom and send it yourself.`);
    }
  }
  return out;
}

export async function declineRequests(deps: DecideDeps, ids: number[], o: { email: boolean; by: DecidedBy; ipHash: string | null }): Promise<Decided> {
  const out: Decided = { done: 0, emailed: 0, problems: [] };
  const found = await deps.load(ids);
  for (const id of ids) {
    const r = found.find((x) => x.id === id);
    if (!r) {
      out.problems.push(`Request ${id} is gone.`);
      continue;
    }
    if (r.status === "declined") {
      out.problems.push(`${r.name} was already declined.`);
      continue;
    }
    const at = new Date(deps.now()).toISOString();
    if (!(await deps.mark(r.id, { status: "declined", decided_at: at, decided_by: o.by, decided_ip_hash: o.ipHash, updated_at: at }))) {
      out.problems.push(`${r.name}: the request could not be saved.`);
      continue;
    }
    out.done++;
    if (o.email && (await deps.send("access_declined", r.email, accessDeclinedEmail()))) out.emailed++;
  }
  return out;
}

/** What the admin reads after a decision. */
export function decidedNotice(verb: "Approved" | "Declined", d: Decided, emailWanted: boolean): string {
  const people = (n: number) => `${n} ${n === 1 ? "request" : "requests"}`;
  const head = d.done ? `${verb} ${people(d.done)}.` : `Nothing was ${verb.toLowerCase()}.`;
  const mail = emailWanted && d.done ? ` ${d.emailed === d.done ? (d.done === 1 ? "The email went." : "Every email went.") : `${d.emailed} of ${d.done} emails went.`}` : "";
  return `${head}${mail}${d.problems.length ? ` ${d.problems.join(" ")}` : ""}`;
}
