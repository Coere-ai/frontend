/**
 * Invite only (docs/accounts.md 3.1.5). An admin switch on /admin/custom
 * and /admin/launch: while it is on, a new account needs a live personal
 * invite, from the growth cookie /welcome/<code> sets or a code typed on
 * sign up. A referral alone is not enough; it still applies beside an
 * invite. Accounts that already exist sign in and use Coere as before:
 * every use of Coere needs an account, so gating account creation is what
 * keeps the product to invited people.
 *
 * Stored in site_settings under INVITE_LOCK_KEY, so it needs no new SQL.
 * Pure, so the tests pin the decision.
 */

export const INVITE_LOCK_KEY = "signup.invite_only";

export interface InviteLockSetting {
  on: boolean;
  /** When an admin last changed it, an ISO time; null before anyone did. */
  changedAt: string | null;
}

export const INVITE_LOCK_OFF: InviteLockSetting = { on: false, changedAt: null };

/** The stored value, checked again. Anything malformed reads as off, as a missing row does. */
export function readInviteLock(value: unknown): InviteLockSetting {
  if (!value || typeof value !== "object") return INVITE_LOCK_OFF;
  const v = value as { on?: unknown; changedAt?: unknown };
  const changedAt = typeof v.changedAt === "string" && !Number.isNaN(Date.parse(v.changedAt)) ? v.changedAt : null;
  return { on: v.on === true, changedAt };
}

/** What growth_invite_status says of the invite a sign up carries; missing when the database cannot answer. */
export type InviteState = "live" | "expired" | "revoked" | "used_up" | "unknown" | "missing";

export type LockAnswer = { ok: true } | { ok: false; why: "no_invite" | "invite_ended" | "unchecked" };

/**
 * Whether this sign up may make an account. With the switch off, always.
 * With it on, only with a live invite: an expired, revoked, used up or
 * unknown one is refused, and so is one the database cannot check, since
 * an admin turned the lock on on purpose. A referral never stands in for
 * an invite.
 */
export function inviteLockAnswer(o: { locked: boolean; invite: InviteState | null; referral?: string | null }): LockAnswer {
  if (!o.locked) return { ok: true };
  if (o.invite === null) return { ok: false, why: "no_invite" };
  if (o.invite === "live") return { ok: true };
  if (o.invite === "missing") return { ok: false, why: "unchecked" };
  return { ok: false, why: "invite_ended" };
}

/** The sign up action's refusal. */
export const INVITE_ONLY = "Coere is invite only for now. Ask for an invite.";

/** What the sign up page says in place of the form. */
export function inviteOnlyCopy(why: Extract<LockAnswer, { ok: false }>["why"]): { title: string; lede: string } {
  if (why === "invite_ended") return { title: "Coere is invite only for now", lede: "The invite saved in this browser no longer works. Ask for a new invite." };
  return { title: "Coere is invite only for now", lede: "Ask for an invite." };
}

/** A typed invite code, or the code inside a pasted invite link. Null for anything else. */
export function typedInvite(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 200) return null;
  const fromLink = /\/welcome\/([0-9A-Za-z]{22})(?:[/?#]|$)/.exec(raw.trim());
  if (fromLink) return fromLink[1];
  const bare = raw.replace(/[\s-]+/g, "");
  return /^[0-9A-Za-z]{22}$/.test(bare) ? bare : null;
}
