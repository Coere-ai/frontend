import "server-only";

import { cookies } from "next/headers";

import type { Utm } from "@/lib/growth/utm";

import { seal, unseal } from "./seal";
import { authSecret } from "./secret";

/**
 * The step a sign up, sign in or reset is waiting on, between the form and
 * the email code. It rides in one sealed, HttpOnly, SameSite=Strict cookie
 * (seal.ts) that lasts 15 minutes, so nothing about it, the password
 * included, is stored on the server or readable in the browser. An account
 * is made only after its code is right, which is why the password has to
 * wait here. A finished or abandoned step deletes the cookie.
 */

export const PENDING_COOKIE = "coere_pending";
const LABEL = "pending-v1";
export const PENDING_MINUTES = 15;

export type Pending =
  | {
      step: "sign_up";
      codeId: string;
      username: string;
      email: string;
      password: string;
      next: string;
      shareUsage: boolean;
      /**
       * Growth, snapshotted when the code was sent (docs/accounts.md 17):
       * the install id the gate passed, the invite and referral codes (the
       * growth cookie's, or one typed by hand), and the link's campaign. A
       * step sealed before these existed reads them as null.
       */
      installId?: string | null;
      /** What let this sign up go on (sign-up-gate.ts signUpPass); a step sealed before it had an install id. */
      pass?: "install" | "invite" | "approved";
      invite?: string | null;
      ref?: string | null;
      utm?: Utm | null;
    }
  | { step: "sign_in"; codeId: string; userId: string; username: string | null; email: string; password: string; next: string }
  | { step: "add_email"; userId: string; username: string | null; oldEmail: string; password: string; next: string; codeId: string | null; email: string | null }
  | { step: "reset"; codeId: string; userId: string | null; next: string };

const options = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/",
  maxAge: PENDING_MINUTES * 60,
};

export async function readPending(): Promise<Pending | null> {
  const secret = authSecret();
  if (!secret) return null;
  return unseal<Pending>(secret, LABEL, (await cookies()).get(PENDING_COOKIE)?.value);
}

export async function writePending(p: Pending): Promise<void> {
  const secret = authSecret();
  if (!secret) throw new Error("no server secret for the pending step");
  (await cookies()).set(PENDING_COOKIE, seal(secret, LABEL, p, Date.now() + PENDING_MINUTES * 60_000), options);
}

export async function clearPending(): Promise<void> {
  (await cookies()).set(PENDING_COOKIE, "", { ...options, maxAge: 0 });
}
