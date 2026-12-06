/**
 * The admin Custom page's invites (docs/accounts.md 17), from
 * admin_growth_invites, and the checks on what the operator types into the
 * New invite form. Pure, so the tests pin both.
 */

import { locales, type Locale } from "@/site/i18n/locales";

import { num } from "./totals";

type Row = Record<string, unknown>;

/** Where every invite link points. */
export const INVITE_SITE = "https://www.coere.ai";
export const inviteLink = (code: string, site = INVITE_SITE): string => `${site}/welcome/${code}`;

export const INVITE_STATUSES = ["created", "opened", "redeemed", "used_up", "expired", "revoked"] as const;
export type InviteStatus = (typeof INVITE_STATUSES)[number];

export const INVITE_STATUS_LABEL: Record<InviteStatus, string> = {
  created: "Created",
  opened: "Opened",
  redeemed: "Redeemed",
  used_up: "Used up",
  expired: "Expired",
  revoked: "Revoked",
};

export interface Redemption {
  userId: string | null;
  username: string | null;
  at: string;
  via: "sign_up" | "admin";
}

export interface InviteRow {
  id: number;
  code: string;
  link: string;
  name: string;
  company: string | null;
  lang: Locale;
  planId: string;
  grantMonths: number | null;
  grantUntil: string | null;
  ceilingMicros: number | null;
  expiresAt: string;
  maxUses: number;
  uses: number;
  opens: number;
  firstOpenedAt: string | null;
  lastOpenedAt: string | null;
  adminNote: string | null;
  note: string | null;
  createdAt: string;
  revokedAt: string | null;
  status: InviteStatus;
  redemptions: Redemption[];
}

const strOrNull = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));

export function toInviteRows(rows: readonly Row[] | null | undefined, site = INVITE_SITE): InviteRow[] {
  return (rows ?? []).map((r) => {
    const code = String(r.code ?? "");
    const lang = String(r.lang ?? "en");
    const status = String(r.status ?? "created");
    return {
      id: num(r.id),
      code,
      link: inviteLink(code, site),
      name: String(r.name ?? ""),
      company: strOrNull(r.company),
      lang: ((locales as readonly string[]).includes(lang) ? lang : "en") as Locale,
      planId: String(r.plan_id ?? "premium"),
      grantMonths: numOrNull(r.grant_months),
      grantUntil: strOrNull(r.grant_until)?.slice(0, 10) ?? null,
      ceilingMicros: numOrNull(r.ceiling_micros),
      expiresAt: String(r.expires_at ?? ""),
      maxUses: num(r.max_uses),
      uses: num(r.uses),
      opens: num(r.opens),
      firstOpenedAt: strOrNull(r.first_opened_at),
      lastOpenedAt: strOrNull(r.last_opened_at),
      adminNote: strOrNull(r.admin_note),
      note: strOrNull(r.note),
      createdAt: String(r.created_at ?? ""),
      revokedAt: strOrNull(r.revoked_at),
      status: ((INVITE_STATUSES as readonly string[]).includes(status) ? status : "created") as InviteStatus,
      redemptions: (Array.isArray(r.redemptions) ? r.redemptions : []).map((x: Row) => ({
        userId: strOrNull(x.userId),
        username: strOrNull(x.username),
        at: String(x.at ?? ""),
        via: x.via === "admin" ? "admin" : "sign_up",
      })),
    };
  });
}

/** "Premium, 3 months", "Premium, for good", "Ultra, until 2027-03-31". */
export function planLength(r: Pick<InviteRow, "planId" | "grantMonths" | "grantUntil">): string {
  const plan = r.planId === "premium" ? "Premium" : r.planId === "ultra" ? "Ultra" : r.planId;
  if (r.grantMonths) return `${plan}, ${r.grantMonths} ${r.grantMonths === 1 ? "month" : "months"}`;
  if (r.grantUntil) return `${plan}, until ${r.grantUntil}`;
  return `${plan}, for good`;
}

// Claimed ----------------------------------------------------------------------------------

/**
 * Claimed means an account holds the invite: it signed up with it, or an
 * admin gave it with Give to an account. Every redemption counts, so an
 * invite with more than one use can be claimed by several accounts.
 */
export const isClaimed = (r: Pick<InviteRow, "redemptions">): boolean => r.redemptions.length > 0;

/** Expired or revoked: the link no longer works for a reason other than its uses running out. */
export const isEnded = (r: Pick<InviteRow, "status">): boolean => r.status === "expired" || r.status === "revoked";

// The Custom list's dot ----------------------------------------------------------------------

export type DotTone = "green" | "red" | "grey";

export interface InviteDot {
  tone: DotTone;
  /** What the dot says to a screen reader, or null when the word beside the name says it. */
  label: string | null;
  /** The small word after the name, or null. */
  word: "Joined" | "Expired" | "Revoked" | null;
}

/**
 * The one mark each invite gets on the Custom list. Green once the link
 * was opened, red before, and Joined after the name once an account holds
 * it. Joined wins over the link ending later, since the person is in. An
 * invite nobody holds whose link expired or was revoked is grey, with the
 * word saying which.
 */
export function inviteDot(r: Pick<InviteRow, "status" | "opens" | "redemptions">): InviteDot {
  if (isClaimed(r)) return { tone: "green", label: "Opened", word: "Joined" };
  if (r.status === "revoked") return { tone: "grey", label: null, word: "Revoked" };
  if (r.status === "expired") return { tone: "grey", label: null, word: "Expired" };
  if (r.opens > 0) return { tone: "green", label: "Opened", word: null };
  return { tone: "red", label: "Not opened", word: null };
}

/** The Custom list's order: newest first, with the grey ones (expired or revoked, nobody joined) newest first under the rest. */
export function orderInvites<T extends Pick<InviteRow, "id" | "createdAt" | "status" | "opens" | "redemptions">>(rows: readonly T[]): T[] {
  const grey = (r: T) => (inviteDot(r).tone === "grey" ? 1 : 0);
  return [...rows].sort((a, b) => grey(a) - grey(b) || b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
}

/** The details' Link line: until when it works, or how it ended. */
export function linkLine(r: Pick<InviteRow, "status" | "expiresAt" | "revokedAt" | "uses" | "maxUses">, day: (iso: string) => string): string {
  if (r.status === "revoked") return r.revokedAt ? `Revoked ${day(r.revokedAt)}` : "Revoked";
  if (r.status === "used_up" || (r.maxUses > 0 && r.uses >= r.maxUses)) return r.maxUses === 1 ? "Used" : "Every use taken";
  if (r.status === "expired") return `Expired ${day(r.expiresAt)}`;
  return `Works until ${day(r.expiresAt)}`;
}

/** The terminal's CLAIMED cell: "no", or the first account and its day, with how many more. */
export function claimedCell(r: Pick<InviteRow, "redemptions">, day: (iso: string) => string): string {
  const [first, ...rest] = r.redemptions ?? [];
  if (!first) return "no";
  const who = first.userId ? (first.username ?? "an account") : "a deleted account";
  return `${who} ${day(first.at)}${rest.length ? ` +${rest.length}` : ""}`;
}

// The New invite form ----------------------------------------------------------------------

export interface InviteInput {
  name: string;
  note: string | null;
  company: string | null;
  planId: "premium" | "ultra";
  grantMonths: number | null;
  grantUntil: string | null;
  ceilingMicros: number | null;
  linkDays: number;
  maxUses: number;
  adminNote: string | null;
  lang: Locale;
}

/** Trimmed text with control characters dropped (line breaks kept when asked), or null when empty. */
export function cleanText(raw: unknown, max: number, lines = false): string | null {
  if (typeof raw !== "string") return null;
  const kept = lines ? raw.replace(/\r\n?/g, "\n").replace(/[^\S\n]+\n/g, "\n") : raw.replace(/\s+/g, " ");
  const bare = kept.replace(lines ? /[\u0000-\u0009\u000B-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g, "").trim();
  if (!bare) return null;
  return bare.slice(0, max);
}

const whole = (raw: unknown): number | null => {
  const s = typeof raw === "string" ? raw.trim() : "";
  return /^\d{1,6}$/.test(s) ? Number(s) : null;
};

/** The operator's dollars as micro dollars: blank, or 10.01 to 100 with at most two places. */
export function readCeilingDollars(raw: unknown): { ok: true; micros: number | null } | { ok: false; error: string } {
  const s = typeof raw === "string" ? raw.trim().replace(/^\$/, "") : "";
  if (s === "") return { ok: true, micros: null };
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return { ok: false, error: "Type the ceiling in dollars, such as 25 or 49.50." };
  const micros = Math.round(Number(s) * 100) * 10_000;
  if (micros < 10_010_000 || micros > 100_000_000) return { ok: false, error: "A raised ceiling is from $10.01 to $100. Leave it blank for the site's ceiling." };
  return { ok: true, micros };
}

export function readInviteInput(get: (name: string) => unknown, today: string): { ok: true; input: InviteInput } | { ok: false; error: string } {
  const name = cleanText(get("name"), 61);
  if (!name) return { ok: false, error: "Type the person's name." };
  if (name.length > 60) return { ok: false, error: "Keep the name to 60 characters." };
  const plan = String(get("plan") ?? "premium");
  if (plan !== "premium" && plan !== "ultra") return { ok: false, error: "Pick Premium or Ultra." };
  const duration = String(get("duration") ?? "forever");
  let grantMonths: number | null = null;
  let grantUntil: string | null = null;
  if (duration === "months") {
    grantMonths = whole(get("months"));
    if (grantMonths === null || grantMonths < 1 || grantMonths > 36) return { ok: false, error: "Give 1 to 36 months." };
  } else if (duration === "until") {
    const until = String(get("until") ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || Number.isNaN(Date.parse(`${until}T00:00:00Z`))) return { ok: false, error: "Pick the last day of the free plan." };
    if (until <= today) return { ok: false, error: "Pick a day after today." };
    grantUntil = until;
  } else if (duration !== "forever") {
    return { ok: false, error: "Pick how long the plan lasts." };
  }
  const ceiling = readCeilingDollars(get("ceiling"));
  if (!ceiling.ok) return ceiling;
  const daysRaw = String(get("linkDays") ?? "").trim();
  const linkDays = daysRaw === "" ? 30 : whole(daysRaw);
  if (linkDays === null || linkDays < 1 || linkDays > 365) return { ok: false, error: "The link lasts 1 to 365 days." };
  const usesRaw = String(get("maxUses") ?? "").trim();
  const maxUses = usesRaw === "" ? 1 : whole(usesRaw);
  if (maxUses === null || maxUses < 1 || maxUses > 100) return { ok: false, error: "Allow 1 to 100 uses." };
  const lang = String(get("lang") ?? "en");
  if (!(locales as readonly string[]).includes(lang)) return { ok: false, error: "Pick a language." };
  return {
    ok: true,
    input: {
      name,
      note: cleanText(get("note"), 600, true),
      company: cleanText(get("company"), 80),
      planId: plan,
      grantMonths,
      grantUntil,
      ceilingMicros: ceiling.micros,
      linkDays,
      maxUses,
      adminNote: cleanText(get("adminNote"), 600, true),
      lang: lang as Locale,
    },
  };
}
