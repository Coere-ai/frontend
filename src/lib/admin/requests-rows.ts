/**
 * The Requests tabs' rows (docs/admin.md, Requests): Inbox, Access and
 * Hiring, read from contact_requests, access_requests and job_applications
 * (migration 20261211000000_admin_round, section R). Pure, so the tests pin
 * the mapping, the labels and the filters.
 */

import { roleBySlug, ROLE_SLUGS, type RoleSlug } from "@/site/content/roles";

type Row = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === "string" ? v : v === null || v === undefined ? "" : String(v));
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const int = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => ((list as readonly string[]).includes(String(v)) ? (v as T) : fallback);

// Inbox ----------------------------------------------------------------------------------

export const CONTACT_STATUSES = ["new", "read", "replied", "archived"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];
export const CONTACT_STATUS_LABEL: Record<ContactStatus, string> = { new: "New", read: "Read", replied: "Replied", archived: "Archived" };

export const TOPIC_LABEL: Record<string, string> = { general: "General", sales: "Sales", press: "Press", support: "Support", partnership: "Partnership" };

export interface ContactRow {
  id: number;
  createdAt: string;
  name: string;
  email: string;
  company: string | null;
  topic: string;
  message: string;
  status: ContactStatus;
  readAt: string | null;
  repliedAt: string | null;
}

export function toContactRows(rows: readonly Row[] | null | undefined): ContactRow[] {
  return (rows ?? []).map((r) => ({
    id: int(r.id),
    createdAt: str(r.created_at),
    name: str(r.name),
    email: str(r.email),
    company: strOrNull(r.company),
    topic: str(r.topic) || "general",
    message: str(r.message),
    status: pick(r.status, CONTACT_STATUSES, "new"),
    readAt: strOrNull(r.read_at),
    repliedAt: strOrNull(r.replied_at),
  }));
}

/** A reply in the admin's own mail app, with the subject and their message quoted. */
export function replyHref(r: Pick<ContactRow, "email" | "name" | "message" | "topic">): string {
  const subject = `Re: your message to Coere`;
  const quoted = r.message
    .split("\n")
    .slice(0, 30)
    .map((l) => `> ${l}`)
    .join("\n");
  const body = `Hi ${r.name.split(" ")[0] ?? ""},\n\n\n\n${quoted}`;
  return `mailto:${encodeURIComponent(r.email).replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// Access ---------------------------------------------------------------------------------

export const ACCESS_STATUSES = ["pending", "approved", "declined"] as const;
export type AccessStatus = (typeof ACCESS_STATUSES)[number];
export const ACCESS_STATUS_LABEL: Record<AccessStatus, string> = { pending: "Pending", approved: "Approved", declined: "Declined" };

export const DECIDED_BY = ["panel", "terminal", "assistant"] as const;
export type DecidedBy = (typeof DECIDED_BY)[number];
export const DECIDED_BY_LABEL: Record<DecidedBy, string> = { panel: "the panel", terminal: "the terminal", assistant: "the assistant" };

export interface InviteState {
  id: number;
  code: string;
  expiresAt: string;
  revokedAt: string | null;
  uses: number;
  maxUses: number;
}

/** Whether an invite still works: not revoked, not expired, a use left. */
export function inviteLive(i: Pick<InviteState, "expiresAt" | "revokedAt" | "uses" | "maxUses">, now: number): boolean {
  return !i.revokedAt && Date.parse(i.expiresAt) > now && i.uses < i.maxUses;
}

export function inviteWord(i: Pick<InviteState, "expiresAt" | "revokedAt" | "uses" | "maxUses"> | null, now: number): string {
  if (!i) return "";
  if (i.revokedAt) return "Invite revoked";
  if (i.uses >= i.maxUses) return "Invite used";
  if (Date.parse(i.expiresAt) <= now) return "Invite expired";
  return "Invite sent";
}

export interface AccessRow {
  id: number;
  createdAt: string;
  name: string;
  email: string;
  company: string | null;
  useCase: string | null;
  status: AccessStatus;
  decidedAt: string | null;
  decidedBy: DecidedBy | null;
  emailedAt: string | null;
  inviteId: number | null;
  invite: Omit<InviteState, "code"> | null;
}

export function toAccessRows(rows: readonly Row[] | null | undefined, invites: readonly Row[] | null | undefined = []): AccessRow[] {
  const byId = new Map((invites ?? []).map((i) => [int(i.id), i]));
  return (rows ?? []).map((r) => {
    const inviteId = r.invite_id === null || r.invite_id === undefined ? null : int(r.invite_id);
    const inv = inviteId !== null ? byId.get(inviteId) : undefined;
    return {
      id: int(r.id),
      createdAt: str(r.created_at),
      name: str(r.name),
      email: str(r.email),
      company: strOrNull(r.company),
      useCase: strOrNull(r.use_case),
      status: pick(r.status, ACCESS_STATUSES, "pending"),
      decidedAt: strOrNull(r.decided_at),
      decidedBy: r.decided_by ? pick(r.decided_by, DECIDED_BY, "panel") : null,
      emailedAt: strOrNull(r.emailed_at),
      inviteId,
      invite: inv ? { id: int(inv.id), expiresAt: str(inv.expires_at), revokedAt: strOrNull(inv.revoked_at), uses: int(inv.uses), maxUses: int(inv.max_uses) } : null,
    };
  });
}

/** Ids from a list the admin picked: whole, positive, no repeats, at most 25 at once. */
export function readIds(raw: unknown, max = 25): number[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > max) return null;
  const ids = raw.map(Number);
  if (!ids.every((n) => Number.isSafeInteger(n) && n > 0)) return null;
  return [...new Set(ids)];
}

// Hiring ---------------------------------------------------------------------------------

export const HIRING_STATUSES = ["new", "reviewing", "interview", "offer", "rejected"] as const;
export type HiringStatus = (typeof HIRING_STATUSES)[number];
export const HIRING_STATUS_LABEL: Record<HiringStatus, string> = { new: "New", reviewing: "Reviewing", interview: "Interview", offer: "Offer", rejected: "Rejected" };

export const RESUME_TYPE_LABEL: Record<string, string> = {
  "application/pdf": "PDF",
  "application/msword": "DOC",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
};

export interface ApplicationRow {
  id: number;
  createdAt: string;
  role: RoleSlug;
  roleTitle: string;
  name: string;
  email: string;
  link: string | null;
  why: string | null;
  status: HiringStatus;
  notes: string | null;
  resumeType: string;
  resumeBytes: number;
  deleteAfter: string;
}

export function toApplicationRows(rows: readonly Row[] | null | undefined): ApplicationRow[] {
  return (rows ?? []).map((r) => {
    const role = pick(r.role, ROLE_SLUGS, "software-engineer-intern");
    return {
      id: int(r.id),
      createdAt: str(r.created_at),
      role,
      roleTitle: roleBySlug(role)?.title ?? role,
      name: str(r.name),
      email: str(r.email),
      link: strOrNull(r.link),
      why: strOrNull(r.why),
      status: pick(r.status, HIRING_STATUSES, "new"),
      notes: strOrNull(r.notes),
      resumeType: RESUME_TYPE_LABEL[str(r.resume_type)] ?? "File",
      resumeBytes: int(r.resume_bytes),
      deleteAfter: str(r.delete_after),
    };
  });
}

/** A link is shown as a link only when it is http or https, as the table's check also holds. */
export function safeLink(link: string | null): string | null {
  return link && /^https?:\/\/[^\s"'<>]+$/i.test(link) ? link : null;
}

// Filters --------------------------------------------------------------------------------

/** Rows whose words hold every word of the query, case folded. */
export function searchRows<T>(rows: readonly T[], query: string, words: (r: T) => string): T[] {
  const parts = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!parts.length) return [...rows];
  return rows.filter((r) => {
    const text = words(r).toLowerCase();
    return parts.every((p) => text.includes(p));
  });
}

/** The counts reader's answer, read safely. */
export function readCounts(raw: unknown): { contact: Record<string, number>; access: Record<string, number>; hiring: Record<string, number> } {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const part = (v: unknown) => Object.fromEntries(Object.entries(v && typeof v === "object" ? (v as Record<string, unknown>) : {}).map(([k, n]) => [k, int(n)]));
  return { contact: part(o.contact), access: part(o.access), hiring: part(o.hiring) };
}
