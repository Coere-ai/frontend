"use server";

import { headers } from "next/headers";

import { adminAction, done, refused, type AdminResult } from "@/lib/admin/action";
import { checkAddress } from "@/lib/admin/email-view";
import { sendEmail } from "@/lib/email/send";
import { adminCheckEmail } from "@/lib/email/templates";
import { addressOf } from "@/lib/security/events";
import { hitLimit, ipSubject } from "@/lib/security/limit";

/**
 * The admin Email page's one action: send the check email to an address the
 * operator types, to see sending work end to end. Five an hour from one
 * address, on top of every admin write's own limit.
 */
export async function sendCheckEmail(form: FormData): Promise<AdminResult> {
  return adminAction("sendCheckEmail", async () => {
    const to = checkAddress(form.get("to"));
    if (!to) return refused("Type one whole email address.");
    if (!(await hitLimit("email_check.ip", ipSubject(addressOf(await headers())))).allowed) return refused("That is five check emails this hour. Wait a while and try again.");
    const sent = await sendEmail({ kind: "admin_check", to, message: adminCheckEmail() });
    if (sent.ok) return done(`Sent to ${to}. Its status shows below once Resend reports it.`);
    if (sent.reason === "not_set_up") return refused("Email is not set up yet. Set RESEND_API_KEY and EMAIL_FROM, then deploy again.");
    return refused("Resend did not take the email. The row below says why.");
  });
}
