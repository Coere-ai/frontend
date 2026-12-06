/**
 * The Security console's words and shapes (docs/security.md 5), pure so the
 * tests pin them: each kind's plain label, which kinds count as
 * suspicious, and the rows the page draws.
 */

export const KIND_LABEL: Record<string, string> = {
  sign_in: "Sign in",
  sign_in_failed: "Failed sign in",
  code_sent: "Code sent",
  sign_up: "Sign up",
  password_set: "Password set",
  username_set: "Username set",
  sign_out: "Sign out",
  device_connected: "Device connected",
  device_revoked: "Device revoked",
  token_rejected: "Refused token",
  rate_limited: "Rate limit hit",
  usage_limited: "Spend limit hit",
  connect_refused: "Connect refused",
  memory_deleted: "Memory deleted",
  memory_backup_on: "Backup turned on",
  account_deleted: "Account deleted",
  org_created: "Organization created",
  org_deleted: "Organization deleted",
  org_invite_sent: "Invite sent",
  org_joined: "Joined an organization",
  org_left: "Left an organization",
  org_member_removed: "Member removed",
  admin_sign_in: "Admin sign in",
  admin_sign_in_failed: "Failed admin sign in",
  admin_viewed_memory: "Admin memory view",
  admin_set_password: "Admin set a password",
  admin_set_username: "Admin set a username",
  admin_set_developer: "Admin changed a developer account",
  scanner_probe: "Scanner probe",
  suspicious_request: "Suspicious request",
  blocked_request: "Blocked request",
  ip_blocked: "Address blocked",
  ip_unblocked: "Address unblocked",
  limit_lifted: "Limit lifted",
  code_failed: "Wrong email code",
  sign_up_refused: "Sign up refused",
  password_reset: "Password reset",
  email_set: "Email added",
  device_trusted: "Device trusted",
  email_bounced: "Email bounced",
  email_campaign_sent: "Email campaign started",
  email_unsubscribed: "Unsubscribed from campaign email",
  email_failed: "Email not sent",
  admin_row_updated: "Admin changed a row",
  admin_row_inserted: "Admin added a row",
  admin_row_deleted: "Admin deleted a row",
  admin_reset_memory: "Admin reset memory",
  admin_reset_everything: "Admin reset everything",
  cloud_rate_limited: "Cloud rate limit hit",
  cloud_bulk_read: "Bulk chat reads",
  frame_session: "New frame session address",
  rules_refused: "Rules refused",
};

/** A kind's label, or the kind itself with spaces for one added later. */
export function kindLabel(kind: string): string {
  return KIND_LABEL[kind] ?? kind.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

/** The same kinds security_event_kinds marks suspicious. */
export const SUSPICIOUS = new Set(["sign_in_failed", "token_rejected", "rate_limited", "connect_refused", "admin_sign_in_failed", "scanner_probe", "suspicious_request", "blocked_request", "code_failed", "sign_up_refused", "cloud_rate_limited", "cloud_bulk_read", "frame_session"]);

export interface SecurityEventView {
  id: number;
  at: string;
  kind: string;
  ip: string | null;
  account: string | null;
  route: string | null;
  reason: string | null;
  country: string | null;
  hits: number;
}

export interface SecurityIpView {
  ip: string;
  hits: number;
  suspicious: number;
  /** The three largest kinds, as "Failed sign in 12". */
  top: string[];
  accounts: number;
  lastAt: string;
  country: string | null;
  blocked: boolean;
}

export interface SecurityBlockView {
  id: number;
  target: string;
  source: "manual" | "auto";
  reason: string;
  createdAt: string;
  expiresAt: string | null;
  liftedAt: string | null;
  live: boolean;
}

export interface SecurityLiftView {
  id: number;
  kind: "ip" | "device";
  label: string;
  reason: string;
  createdAt: string;
  expiresAt: string;
}

/** A row of admin_security_ips as the page draws it. */
export function ipView(r: { ip: string; hits: number | string; suspicious: number | string; kinds: Record<string, number> | null; accounts: number; last_at: string; country: string | null; blocked: boolean }): SecurityIpView {
  const top = Object.entries(r.kinds ?? {})
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([k, n]) => `${kindLabel(k)} ${n}`);
  return { ip: r.ip, hits: Number(r.hits), suspicious: Number(r.suspicious), top, accounts: r.accounts, lastAt: r.last_at, country: r.country, blocked: r.blocked };
}

/** A block row, live when not lifted and not past its end. */
export function blockView(r: { id: number | string; target: string; source: string; reason: string | null; created_at: string; expires_at: string | null; lifted_at: string | null }, now: number = Date.now()): SecurityBlockView {
  const live = !r.lifted_at && (!r.expires_at || Date.parse(r.expires_at) > now);
  // A single address reads without its /32 or /128.
  const target = r.target.replace(/\/(32|128)$/, "");
  return { id: Number(r.id), target, source: r.source === "auto" ? "auto" : "manual", reason: r.reason ?? "", createdAt: r.created_at, expiresAt: r.expires_at, liftedAt: r.lifted_at, live };
}

/** How long a block lasts, as the form offers it. */
export const BLOCK_FOR = [
  { value: "60", label: "1 hour" },
  { value: "1440", label: "1 day" },
  { value: "10080", label: "7 days" },
  { value: "43200", label: "30 days" },
  { value: "forever", label: "Until lifted" },
] as const;

/** How long a lift lasts. */
export const LIFT_FOR = [
  { value: "24", label: "1 day" },
  { value: "168", label: "7 days" },
  { value: "720", label: "30 days" },
  { value: "2160", label: "90 days" },
] as const;

/** Minutes for a block, or null for until lifted; undefined for anything the form does not offer. */
export function blockMinutes(raw: unknown): number | null | undefined {
  const hit = BLOCK_FOR.find((o) => o.value === raw);
  if (!hit) return undefined;
  return hit.value === "forever" ? null : Number(hit.value);
}

/** Hours for a lift; undefined for anything the form does not offer. */
export function liftHours(raw: unknown): number | undefined {
  const hit = LIFT_FOR.find((o) => o.value === raw);
  return hit ? Number(hit.value) : undefined;
}

/** A device id as the site's device cookie and the extension's install id write it. */
export function cleanDeviceId(raw: unknown): string | null {
  const s = typeof raw === "string" ? raw.trim() : "";
  return /^[A-Za-z0-9_-]{8,128}$/.test(s) ? s : null;
}

/** The device id of an accounts per browser refusal (sign-up-steps.ts writes "... Device <id>"), or null. */
export function refusedDevice(kind: string, reason: string | null): string | null {
  if (kind !== "sign_up_refused" || !reason) return null;
  const m = /\bDevice ([A-Za-z0-9_-]{8,128})$/.exec(reason.trim());
  return m ? m[1] : null;
}

/** A short plain reason: one line, at most 200 characters, no control characters. */
export function cleanReason(raw: unknown): string {
  return (typeof raw === "string" ? raw : "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}
