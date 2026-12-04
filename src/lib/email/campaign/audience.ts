/**
 * Who a campaign goes to (docs/admin.md, Emails): the audience the admin
 * picks, read from a form or a query, and the list made from the people the
 * database holds, with the addresses left out and why. Pure, so the tests
 * pin every rule; src/lib/email/campaign/audience-load.ts reads the people.
 */

export const WAITLIST_LISTS = ["all", "developers", "connect", "teams"] as const;
export type WaitlistList = (typeof WAITLIST_LISTS)[number];

export type AudienceSpec =
  | { kind: "waitlist"; list: WaitlistList }
  | { kind: "accounts"; plan: string | null; verifiedOnly: boolean }
  | { kind: "invites" }
  | { kind: "pasted"; text: string };

export const AUDIENCE_KINDS = ["waitlist", "accounts", "invites", "pasted"] as const;

/** Most addresses one pasted list may hold, checked on the server. */
export const MAX_PASTED = 5000;
/** Most characters a pasted list may be: 5,000 lines of 64 on average, room for "Name <address>" lines. */
export const MAX_PASTED_CHARS = MAX_PASTED * 64;
/** Most addresses one campaign may hold. */
export const MAX_RECIPIENTS = 100_000;

const WAITLIST_NAMES: Record<WaitlistList, string> = {
  all: "Everyone on the waitlist",
  developers: "The developer waitlist",
  connect: "Coere Connect interest",
  teams: "Coere for Teams interest",
};

/** The audience in a few plain words, for the confirmation and the campaign row. */
export function audienceLabel(a: AudienceSpec, planNames: Record<string, string> = {}): string {
  switch (a.kind) {
    case "waitlist":
      return WAITLIST_NAMES[a.list];
    case "accounts": {
      const who = a.plan ? `${planNames[a.plan] ?? a.plan} accounts` : "All accounts";
      return a.verifiedOnly ? `${who} with a verified email` : who;
    }
    case "invites":
      return "People who used an invite";
    case "pasted":
      return "A pasted list";
  }
}

const PLAN = /^[a-z][a-z0-9_]{0,31}$/;

/** An audience from untrusted input (a form, a query, the assistant), or null. */
export function readAudience(raw: unknown): AudienceSpec | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  switch (r.kind) {
    case "waitlist":
      return (WAITLIST_LISTS as readonly unknown[]).includes(r.list ?? "all") ? { kind: "waitlist", list: (r.list ?? "all") as WaitlistList } : null;
    case "accounts": {
      const plan = typeof r.plan === "string" && r.plan !== "" && r.plan !== "any" ? r.plan : null;
      if (plan !== null && !PLAN.test(plan)) return null;
      return { kind: "accounts", plan, verifiedOnly: r.verifiedOnly === true || r.verifiedOnly === "true" };
    }
    case "invites":
      return { kind: "invites" };
    case "pasted":
      return typeof r.text === "string" && pastedProblem(r.text) === null ? { kind: "pasted", text: r.text } : null;
    default:
      return null;
  }
}

/** Why a pasted list cannot be used, or null: too long, or more than MAX_PASTED addresses (every address counts, a repeat or one that is not whole too). */
export function pastedProblem(text: string): string | null {
  if (text.length > MAX_PASTED_CHARS) return `That list is too long. Paste at most ${MAX_PASTED.toLocaleString("en-US")} addresses.`;
  const { emails, invalid } = parsePasted(text);
  if (emails.length + invalid > MAX_PASTED) return `A pasted list holds at most ${MAX_PASTED.toLocaleString("en-US")} addresses.`;
  return null;
}

const EMAIL = /^[^\s@<>,;"'()[\]\\]+@[^\s@<>,;"'()[\]\\]+\.[^\s@<>,;"'()[\]\\]{2,}$/;
/** Placeholder addresses of accounts made before email codes; they take no mail. */
const PLACEHOLDER = /@users\.coere\.ai$/i;

/** A whole address, lowercase, or null. */
export function normalEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const e = raw.trim().replace(/^mailto:/i, "").toLowerCase();
  return e.length >= 6 && e.length <= 254 && EMAIL.test(e) ? e : null;
}

/** The addresses in a pasted list: split on commas, semicolons, spaces and lines; "Name <a@b.c>" reads as a@b.c. */
export function parsePasted(text: string): { emails: string[]; invalid: number } {
  const emails: string[] = [];
  let invalid = 0;
  const parts = text
    .replace(/<([^<>\s]+@[^<>\s]+)>/g, " $1 ")
    .split(/[\s,;]+/)
    .filter(Boolean);
  for (const p of parts) {
    const e = normalEmail(p.replace(/^["'(<]+|[>"')]+$/g, ""));
    if (e) emails.push(e);
    else if (p.includes("@")) invalid += 1;
  }
  return { emails, invalid };
}

/** One person the database or the pasted list offers. */
export interface Candidate {
  email: string | null;
  userId: string | null;
  firstName: string | null;
  username: string | null;
  /** A suspended account gets no campaign mail. */
  suspended?: boolean;
}

export interface Exclusions {
  /** Unsubscribed, hard bounced or marked as spam. */
  suppressed: number;
  /** The same address more than once. */
  duplicate: number;
  /** No address, a placeholder address or one that is not whole. */
  noEmail: number;
  suspended: number;
}

export interface Audience {
  recipients: Candidate[];
  excluded: Exclusions;
  /** Everything left out. */
  excludedTotal: number;
  /** More than MAX_RECIPIENTS were found; the list stops there. */
  capped: boolean;
}

/**
 * The recipients from the candidates: each address once (the first, which
 * keeps its name), lowercase, never a placeholder, a suspended account or a
 * suppressed address. `invalid` adds addresses a pasted list could not read.
 */
export function assembleAudience(candidates: readonly Candidate[], suppressed: ReadonlySet<string>, invalid = 0): Audience {
  const excluded: Exclusions = { suppressed: 0, duplicate: 0, noEmail: invalid, suspended: 0 };
  const seen = new Set<string>();
  const recipients: Candidate[] = [];
  let capped = false;
  for (const c of candidates) {
    const email = normalEmail(c.email);
    if (!email || PLACEHOLDER.test(email)) {
      excluded.noEmail += 1;
      continue;
    }
    if (seen.has(email)) {
      excluded.duplicate += 1;
      continue;
    }
    seen.add(email);
    if (c.suspended) {
      excluded.suspended += 1;
      continue;
    }
    if (suppressed.has(email)) {
      excluded.suppressed += 1;
      continue;
    }
    if (recipients.length >= MAX_RECIPIENTS) {
      capped = true;
      continue;
    }
    recipients.push({ email, userId: c.userId, firstName: c.firstName, username: c.username });
  }
  const excludedTotal = excluded.suppressed + excluded.duplicate + excluded.noEmail + excluded.suspended;
  return { recipients, excluded, excludedTotal, capped };
}

/** A sample of the list for the confirmation: the first few, each address masked. */
export function sampleOf(recipients: readonly Candidate[], n = 5): { email: string; firstName: string | null }[] {
  return recipients.slice(0, n).map((r) => ({ email: maskEmail(r.email ?? ""), firstName: r.firstName }));
}

/** "maya@fernhill.example" as "ma••@fernhill.example": enough to recognise, not to copy. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "••••";
  const user = email.slice(0, at);
  const keep = user.length <= 2 ? 1 : 2;
  return `${user.slice(0, keep)}${"•".repeat(Math.max(2, Math.min(6, user.length - keep)))}${email.slice(at)}`;
}

/** The typed word a send over this many addresses needs. */
export const CONFIRM_OVER = 50;
export const CONFIRM_WORD = "SEND";

/** True when the send may go: small sends need no word; larger ones need SEND typed exactly. */
export function confirmOk(count: number, typed: unknown): boolean {
  if (count <= CONFIRM_OVER) return true;
  return typeof typed === "string" && typed.trim() === CONFIRM_WORD;
}

/**
 * Why a campaign may not start with `count` addresses, the audience as the
 * server built it again just now, or null. `shown` is the count the admin
 * confirmed (the assistant's card passes its own): a send never goes to
 * more addresses than that. `typed` is the word typed for a large send.
 */
export function startProblem(count: number, o: { shown?: unknown; typed?: unknown }): string | null {
  if (count === 0) return "Nobody is left in that audience after the exclusions.";
  if (o.shown !== undefined && o.shown !== null) {
    const shown = typeof o.shown === "number" ? o.shown : Number.NaN;
    if (!Number.isInteger(shown) || shown < 1) return "The count to confirm is missing. Count the audience again.";
    if (count > shown) {
      return `The audience is ${count.toLocaleString("en-US")} addresses now, more than the ${shown.toLocaleString("en-US")} you confirmed. Nothing was sent. Count it again and confirm the new number.`;
    }
  }
  if (!confirmOk(count, o.typed)) return `Type ${CONFIRM_WORD} to send to more than ${CONFIRM_OVER} addresses.`;
  return null;
}
