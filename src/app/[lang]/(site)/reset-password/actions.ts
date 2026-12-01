"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { safeNext } from "@/lib/auth/next-path";
import type { ResetState } from "@/lib/auth/reset-state";
import { finishReset, restartReset, startReset } from "@/lib/auth/reset-steps";

/** The reset form's actions (docs/accounts.md 3.5). The rules live in src/lib/auth/reset-steps.ts. */
export async function resetPassword(previous: ResetState, form: FormData): Promise<ResetState> {
  const prev: ResetState = { ...previous, next: safeNext(String(form.get("next") ?? previous.next ?? "")) };
  const intent = String(form.get("intent") ?? "ask");
  const head = await headers();
  if (intent === "restart") return restartReset(prev);
  if (intent === "code") {
    const next = await finishReset(prev, form, head);
    if (next) return next;
    redirect(prev.next);
  }
  return startReset(prev, form, head);
}
