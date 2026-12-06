"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { googleStart } from "@/lib/auth/google";

/** Continue with Google: off to Google's sign in, or back to sign in with a line when it could not start. */
export async function continueWithGoogle(form: FormData): Promise<void> {
  const url = await googleStart(form, (await headers()).get("origin"));
  redirect(url ?? "/sign-in?google=failed");
}
