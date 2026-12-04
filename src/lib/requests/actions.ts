"use server";

import { headers } from "next/headers";

import { limitSecret } from "@/lib/security/limit-core";

import type { FormAnswer } from "./fields";
import type { AccessField, ApplicationField, ContactField } from "./forms";
import { makeFormToken } from "./guard";
import { realSubmitDeps } from "./store";
import { submitAccess, submitApplication, submitContact } from "./submit";

/**
 * The public request forms' server actions: Contact, Request access and
 * the careers application (docs/security.md 13). None needs an account, so
 * there is no session to check: the honeypot, the signed fill time, the
 * limits, the caps and the server only tables are the whole guard.
 */

/** The signed time a form opened, asked for when it first shows. */
export async function startRequestForm(): Promise<string> {
  return makeFormToken(Date.now(), limitSecret());
}

export async function sendContactRequest(_prev: FormAnswer<ContactField>, form: FormData): Promise<FormAnswer<ContactField>> {
  return submitContact(realSubmitDeps(await headers()), (n) => form.get(n));
}

export async function sendAccessRequest(_prev: FormAnswer<AccessField>, form: FormData): Promise<FormAnswer<AccessField>> {
  return submitAccess(realSubmitDeps(await headers()), (n) => form.get(n));
}

export async function sendApplication(_prev: FormAnswer<ApplicationField>, form: FormData): Promise<FormAnswer<ApplicationField>> {
  const raw = form.get("resume");
  const file = raw instanceof File ? { size: raw.size, type: raw.type, bytes: async () => new Uint8Array(await raw.arrayBuffer()) } : null;
  return submitApplication(realSubmitDeps(await headers()), (n) => form.get(n), file);
}
