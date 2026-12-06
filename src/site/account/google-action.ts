"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { googleStart } from "@/lib/auth/google";
import { addressOf } from "@/lib/security/address";

/** Continue with Google: off to Google's sign in, or back to sign in with a line when it could not start. */
export async function continueWithGoogle(form: FormData): Promise<void> {
  const h = await headers();
  const url = await googleStart(form, h.get("origin"), addressOf(h));
  redirect(url ?? "/sign-in?google=failed");
}
