/**
 * The admin Email page's words and sums (docs/launch.md, Email), pure so the
 * tests pin them: each kind's and status's plain label, and the counts
 * rows of admin_email_counts() added up by status, by kind and by day.
 */

export const EMAIL_KIND_LABEL: Record<string, string> = {
  sign_up_code: "Sign up code",
  sign_in_code: "New device code",
  reset_code: "Password reset code",
  add_email_code: "Add an email code",
  already_registered: "Already has an account",
  admin_check: "Admin check",
  campaign: "Campaign",
  campaign_check: "Campaign check copy",
  access_received: "Access request received",
  access_approved: "Access approved",
  access_declined: "Access declined",
  application_received: "Application received",
  admin_notice: "Admin notice",
};

export const EMAIL_STATUS_LABEL: Record<string, string> = {
  queued: "Waiting",
  sent: "Sent",
  delayed: "Delayed",
  delivered: "Delivered",
  opened: "Opened",
  clicked: "Clicked",
  bounced: "Bounced",
  complained: "Marked as spam",
  failed: "Not sent",
};

export const emailKindLabel = (k: string): string => EMAIL_KIND_LABEL[k] ?? k.replace(/_/g, " ");
export const emailStatusLabel = (s: string): string => EMAIL_STATUS_LABEL[s] ?? s;

/** Statuses that mean the email reached its inbox: an open or a click comes after a delivery. */
export const REACHED = new Set(["delivered", "opened", "clicked"]);

/** Statuses that mean the email did not reach its inbox. */
export const PROBLEM_STATUSES = new Set(["bounced", "complained", "failed"]);

export interface EmailCountRow {
  day: string;
  kind: string;
  status: string;
  messages: number;
}

export interface EmailTotals {
  all: number;
  delivered: number;
  /** Handed to Resend with no delivery event yet: sent, waiting or delayed. */
  onTheWay: number;
  bounced: number;
  complained: number;
  failed: number;
}

export interface EmailKindRow {
  kind: string;
  label: string;
  all: number;
  delivered: number;
  problems: number;
}

export interface EmailDayRow {
  day: string;
  all: number;
  problems: number;
}

export function summarizeEmail(rows: EmailCountRow[]): { totals: EmailTotals; byKind: EmailKindRow[]; byDay: EmailDayRow[] } {
  const totals: EmailTotals = { all: 0, delivered: 0, onTheWay: 0, bounced: 0, complained: 0, failed: 0 };
  const kinds = new Map<string, EmailKindRow>();
  const days = new Map<string, EmailDayRow>();
  for (const r of rows) {
    const n = Math.max(0, Math.floor(Number(r.messages) || 0));
    totals.all += n;
    const reached = REACHED.has(r.status);
    if (reached) totals.delivered += n;
    else if (r.status === "bounced") totals.bounced += n;
    else if (r.status === "complained") totals.complained += n;
    else if (r.status === "failed") totals.failed += n;
    else totals.onTheWay += n;
    const problem = PROBLEM_STATUSES.has(r.status) ? n : 0;
    const k = kinds.get(r.kind) ?? { kind: r.kind, label: emailKindLabel(r.kind), all: 0, delivered: 0, problems: 0 };
    k.all += n;
    k.problems += problem;
    if (reached) k.delivered += n;
    kinds.set(r.kind, k);
    const day = String(r.day).slice(0, 10);
    const d = days.get(day) ?? { day, all: 0, problems: 0 };
    d.all += n;
    d.problems += problem;
    days.set(day, d);
  }
  return {
    totals,
    byKind: [...kinds.values()].sort((a, b) => b.all - a.all || a.label.localeCompare(b.label)),
    byDay: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
  };
}

/** The share delivered, of the emails that have an answer either way, as a whole percent; null with none. */
export function deliveredShare(t: EmailTotals): number | null {
  const settled = t.delivered + t.bounced + t.complained + t.failed;
  return settled === 0 ? null : Math.round((t.delivered / settled) * 100);
}

/** The address an admin types for the check email: a whole address, or null. */
export function checkAddress(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email) ? email : null;
}
