import { googleAvatar } from "../account/avatar";
import type { SignUpPass } from "../growth/sign-up-gate";

/**
 * What happens once Google sends a person back (docs/accounts.md 3.1.6). By
 * then Supabase has traded the code for a session, so a Google user exists:
 *
 * - An email Google has not verified signs in to nothing. A user made just
 *   now for it is deleted again.
 * - A user that is an existing account (it has its email and password, or a
 *   username) signs in. Supabase links the Google identity to the account
 *   with the same email only when Google says the email is verified, which
 *   the first rule also holds to.
 * - A new user stays only under the sign up rule (sign-up-gate.ts
 *   signUpPass): an installed Coere, a live invite or an approved access
 *   request for the email. Without one it is deleted again, and the person
 *   gets the Request access form filled with their Google name and email.
 *
 * Apart from Supabase and the cookies, so the tests hand it a stand in.
 */

export interface GoogleIdentity {
  provider: string;
  identity_data?: Record<string, unknown> | null;
}

export interface GoogleUser {
  id: string;
  email: string | null;
  identities: readonly GoogleIdentity[];
  meta: Record<string, unknown>;
}

/** What the button sealed before the trip to Google. */
export interface GoogleIntent {
  next: string;
  installId: string | null;
}

/** Why a Google sign in ended without an account. Each has a line on the sign in page. */
export type GoogleRefusal = "unverified" | "has_account" | "invite_only" | "device" | "address_day" | "no_device" | "failed";

export type GoogleOutcome = { kind: "signed_in"; next: string } | { kind: "request_access"; name: string; email: string } | { kind: "refused"; reason: GoogleRefusal };

export interface NewAccount {
  userId: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  pass: SignUpPass;
  installId: string | null;
  invite: string | null;
}

export interface GoogleDeps {
  /** The profile's username, or null when it has none or no profile. */
  username(userId: string): Promise<string | null>;
  /** Whether another account already holds this email. */
  emailHeldByOther(email: string, userId: string): Promise<boolean>;
  installOk(installId: string | null, next: string): Promise<boolean>;
  /** The live invite this browser carries, or null. */
  liveInvite(): Promise<string | null>;
  approved(email: string): Promise<{ invite: string | null } | null>;
  inviteOnly(): Promise<boolean>;
  /** Deletes the auth user (its profile goes with it). */
  removeUser(userId: string): Promise<void>;
  /** Signs this browser out of the Google session Supabase just made. */
  endSession(): Promise<void>;
  /** Turns the new user into an account: the device and network limits, a username, the invite and referral. A refusal leaves the user to be deleted. */
  makeAccount(a: NewAccount): Promise<{ ok: true } | { ok: false; reason: Exclude<GoogleRefusal, "unverified" | "has_account"> }>;
  /** Finishes a sign in: stores the picture, trusts the device, marks the browser signed in and logs it. */
  signedIn(userId: string, avatarUrl: string | null, made: boolean): Promise<void>;
}

/** Whether Google says it verified the email. */
export function googleVerified(user: GoogleUser): boolean {
  const google = user.identities.find((i) => i.provider === "google");
  const said = google?.identity_data?.email_verified ?? user.meta.email_verified;
  return said === true || said === "true";
}

/** The name Google gave, or the email's first part. */
export function googleName(user: GoogleUser): string {
  const raw = [user.meta.full_name, user.meta.name].find((v): v is string => typeof v === "string" && v.trim() !== "");
  return (raw ?? (user.email ?? "").split("@")[0]).trim().slice(0, 60);
}

export async function finishGoogle(d: GoogleDeps, user: GoogleUser, intent: GoogleIntent): Promise<GoogleOutcome> {
  const email = (user.email ?? "").trim().toLowerCase();
  const existing = user.identities.some((i) => i.provider !== "google") || (await d.username(user.id)) !== null;
  const refuse = async (reason: GoogleRefusal, remove: boolean): Promise<GoogleOutcome> => {
    await d.endSession();
    if (remove) await d.removeUser(user.id);
    return { kind: "refused", reason };
  };

  if (!email || !googleVerified(user)) return refuse("unverified", !existing);
  const avatarUrl = googleAvatar(user.meta);
  if (existing) {
    await d.signedIn(user.id, avatarUrl, false);
    return { kind: "signed_in", next: intent.next };
  }
  // Supabase left an existing account with this email unlinked (its email was never confirmed): no second account.
  if (await d.emailHeldByOther(email, user.id)) return refuse("has_account", true);

  const name = googleName(user);
  const invite = await d.liveInvite();
  if ((await d.inviteOnly()) && !invite) return refuse("invite_only", true);
  let pass: SignUpPass | null = (await d.installOk(intent.installId, intent.next)) ? "install" : invite ? "invite" : null;
  let grant: { invite: string | null } | null = null;
  if (!pass) {
    grant = await d.approved(email);
    if (grant) pass = "approved";
  }
  if (!pass) {
    await d.endSession();
    await d.removeUser(user.id);
    return { kind: "request_access", name, email };
  }
  const made = await d.makeAccount({ userId: user.id, email, name, avatarUrl, pass, installId: pass === "install" ? intent.installId : null, invite: invite ?? grant?.invite ?? null }).catch(() => ({ ok: false as const, reason: "failed" as const }));
  if (!made.ok) return refuse(made.reason, true);
  await d.signedIn(user.id, avatarUrl, true);
  return { kind: "signed_in", next: intent.next };
}

/** The sign in page's line for each refusal. */
export function googleRefusalCopy(reason: string | null | undefined): string | null {
  switch (reason) {
    case "unverified":
      return "Google has not confirmed this email, so it cannot sign you in. Use your email and password.";
    case "has_account":
      return "This email already has a Coere account. Sign in with your password.";
    case "invite_only":
      return "Coere is invite only right now. Open your invite link, then continue with Google.";
    case "device":
      return "This browser already made a Coere account, and each device may make one. Sign in to it instead.";
    case "address_day":
      return "Too many accounts were made from this network today. Try again tomorrow.";
    case "no_device":
      return "Your browser did not keep the cookie sign up needs. Allow cookies for coere.ai and try again.";
    case "failed":
      return "Google sign in did not work. Try again.";
    default:
      return null;
  }
}

/** A username from the Google name or email: letters, numbers and underscores, 3 to 24, with a number added when taken. */
export function usernameCandidates(name: string, email: string, n = 6, rand: () => number = Math.random): string[] {
  const base = (s: string) =>
    s
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 18);
  let root = base(email.split("@")[0]) || base(name);
  if (root.length < 3) root = `${root}_user`.replace(/^_/, "");
  const out = [root];
  while (out.length < n) out.push(`${root}_${Math.floor(1000 + rand() * 9000)}`);
  return out;
}
