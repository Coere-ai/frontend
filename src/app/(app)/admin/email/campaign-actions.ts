"use server";

import { headers } from "next/headers";

import { adminAction, done, refused, type AdminResult } from "@/lib/admin/action";
import { isUuid } from "@/lib/admin/http";
import { checkAddress } from "@/lib/admin/email-view";
import { emailSetup } from "@/lib/email/config";
import { pastedProblem, readAudience, startProblem } from "@/lib/email/campaign/audience";
import { readTemplateInput } from "@/lib/email/campaign/input";
import { renderFor } from "@/lib/email/campaign/render";
import { sanitizeEmailHtml } from "@/lib/email/campaign/sanitize";
import { listUnsubscribeHeaders } from "@/lib/email/campaign/unsubscribe";
import {
  buildAudience,
  campaignCopy,
  createCampaign,
  deleteTemplate as removeTemplate,
  getTemplate,
  globals,
  MigrationMissing,
  NEEDS_MIGRATION,
  readPostalAddress,
  saveTemplate as storeTemplate,
  sendChunk,
  setCampaignStatus,
  unsubscribeFor,
  writePostalAddress,
} from "@/lib/email/campaign/server";
import type { ChunkReport } from "@/lib/email/campaign/sending";
import { sendEmail } from "@/lib/email/send";
import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { hitLimit, ipSubject } from "@/lib/security/limit";

/**
 * The admin Email page's campaign actions (docs/admin.md, Emails). Each is
 * an adminAction: the admin session is checked again, the admin write limit
 * counts, and a failure answers fixed words. Starting a campaign also
 * counts against its own limit (20 an hour), checks the typed confirm on the
 * server, builds the audience again rather than trust the page's count
 * (and refuses when it is larger than the count the admin confirmed), and
 * writes email_campaign_sent to the security log. The assistant calls the
 * same actions (src/admin/email/assistant-tools.ts).
 */

const migrationRefusal = (e: unknown): AdminResult => {
  if (e instanceof MigrationMissing) return refused(NEEDS_MIGRATION);
  throw e;
};

/** Saves a template, new or changed. Its HTML is cleaned first; the notice says what was taken out. */
export async function saveTemplate(input: unknown): Promise<AdminResult> {
  return adminAction("saveTemplate", async () => {
    const t = readTemplateInput(input);
    if (!t.ok) return refused(t.error);
    const cleaned = sanitizeEmailHtml(t.value.html);
    try {
      const id = await storeTemplate({ ...t.value, html: cleaned.html });
      const note = cleaned.removed.length ? ` Taken out of the HTML: ${cleaned.removed.join(", ")}.` : "";
      return { ok: true, notice: `Saved.${note}`, id };
    } catch (e) {
      return migrationRefusal(e);
    }
  });
}

export async function deleteTemplate(id: unknown): Promise<AdminResult> {
  return adminAction("deleteTemplate", async () => {
    if (!isUuid(id)) return refused("That template is gone.");
    try {
      return (await removeTemplate(id)) ? done("Deleted. Campaigns already sent keep their own copy.") : refused("That template is gone.");
    } catch (e) {
      return migrationRefusal(e);
    }
  });
}

/** Sends one copy of the editor's template, as it is now, to an address the admin types. */
export async function sendTemplateCheck(input: unknown, to: unknown): Promise<AdminResult> {
  return adminAction("sendTemplateCheck", async () => {
    const address = checkAddress(to);
    if (!address) return refused("Type one whole email address.");
    const t = readTemplateInput(input);
    if (!t.ok) return refused(t.error);
    if (emailSetup().mode === "off") return refused("Email is not set up yet. Set RESEND_API_KEY and EMAIL_FROM, then deploy again.");
    if (!(await hitLimit("email_campaign_check.ip", ipSubject(addressOf(await headers())))).allowed) return refused("That is 30 check copies this hour. Wait a while and try again.");
    const unsub = unsubscribeFor(null);
    if (!unsub) return refused("Set SECURITY_SALT so unsubscribe links can be signed.");
    const postal = await readPostalAddress().catch(() => "");
    const copy = campaignCopy({ ...t.value, html: t.value.html }, postal);
    const url = unsub(address);
    const r = renderFor(copy, { ...globals(postal), first_name: "", username: "", email: address, unsubscribe_url: url });
    const sent = await sendEmail({ kind: "campaign_check", to: address, message: { subject: `[Check] ${r.subject}`.slice(0, 200), html: r.html, text: r.text }, headers: listUnsubscribeHeaders(url) });
    if (sent.ok) return done(`Sent a check copy to ${address}.`);
    return refused(sent.reason === "not_set_up" ? "Email is not set up yet." : "Resend did not take the email. The Outbound tab says why.");
  });
}

/** The assistant's check copy: a saved template, by id, to the address the admin gave. */
export async function sendSavedTemplateCheck(templateId: unknown, to: unknown): Promise<AdminResult> {
  return adminAction("sendSavedTemplateCheck", async () => {
    if (!isUuid(templateId)) return refused("That template is gone.");
    try {
      const t = await getTemplate(templateId);
      if (!t) return refused("That template is gone.");
      // The send itself checks the session, the limits and the address again.
      return await sendTemplateCheck({ name: t.name, subject: t.subject, preheader: t.preheader, html: t.html, text: t.text }, to);
    } catch (e) {
      return migrationRefusal(e);
    }
  });
}

export async function savePostalAddress(text: unknown): Promise<AdminResult> {
  return adminAction("savePostalAddress", async () => {
    const value = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
    if (value.length > 300) return refused("Keep the address under 300 characters.");
    if (/[<>{}]/.test(value)) return refused("The address cannot hold < > { or }.");
    await writePostalAddress(value);
    return done(value ? "Saved. Every campaign email carries it from now on." : "Cleared. Campaign emails go without a postal address until you set one.");
  });
}

/**
 * Starts a campaign: the template's copy as it is now, to the audience as it
 * is now. Nothing more goes out here; the page then sends it a chunk at a
 * time (sendCampaignChunk).
 */
export async function startCampaign(o: { templateId: unknown; audience: unknown; confirm?: unknown; count?: unknown }): Promise<AdminResult> {
  return adminAction(
    "startCampaign",
    async () => {
      if (!isUuid(o.templateId)) return refused("Pick a template.");
      const raw = o.audience as { kind?: unknown; text?: unknown } | null;
      const tooMany = raw?.kind === "pasted" && typeof raw.text === "string" ? pastedProblem(raw.text) : null;
      if (tooMany) return refused(tooMany);
      const spec = readAudience(o.audience);
      if (!spec) return refused("Pick an audience.");
      const setup = emailSetup();
      if (setup.mode === "off") return refused("Email is not set up yet. Set RESEND_API_KEY and EMAIL_FROM, then deploy again.");
      if (!unsubscribeFor(null)) return refused("Set SECURITY_SALT so unsubscribe links can be signed.");
      try {
        const template = await getTemplate(o.templateId);
        if (!template) return refused("That template is gone.");
        const audience = await buildAudience(spec);
        const count = audience.recipients.length;
        // Never more addresses than the admin confirmed, and SEND typed past 50.
        const problem = startProblem(count, { shown: o.count, typed: o.confirm });
        if (problem) return refused(problem);
        const postal = await readPostalAddress();
        const copy = campaignCopy({ subject: template.subject, preheader: template.preheader, html: template.html, text: template.text }, postal);
        const from = setup.mode === "resend" ? setup.from : "local-sink@coere.ai";
        const id = await createCampaign({ templateId: template.id, name: template.name, copy, spec, audience, from });
        await logSecurityEvent("email_campaign_sent", { headers: await headers(), route: "/admin/email", reason: `Campaign ${id}: ${count} addresses, ${audience.label}`.slice(0, 200) });
        return { ok: true, notice: `Sending to ${count.toLocaleString("en-US")} addresses.`, id };
      } catch (e) {
        return migrationRefusal(e);
      }
    },
    { limit: "email_campaign.ip" },
  );
}

export type ChunkResult = { ok: true; report: ChunkReport | { state: "not_set_up" } } | { ok: false; error: string };

/** Sends the campaign's next chunk: a few batches, well inside a function's time. The page calls it again while it says sending. */
export async function sendCampaignChunk(id: unknown): Promise<ChunkResult> {
  let report: ChunkReport | { state: "not_set_up" } | null = null;
  const r = await adminAction("sendCampaignChunk", async () => {
    if (!isUuid(id)) return refused("That campaign is gone.");
    try {
      report = await sendChunk(id);
      return done("ok");
    } catch (e) {
      return migrationRefusal(e);
    }
  });
  if (!r.ok) return r;
  return { ok: true, report: report ?? { state: "missing", sent: 0, failed: 0, batches: 0 } };
}

export async function setCampaign(id: unknown, status: unknown): Promise<AdminResult> {
  return adminAction("setCampaign", async () => {
    if (!isUuid(id)) return refused("That campaign is gone.");
    if (status !== "paused" && status !== "sending" && status !== "cancelled") return refused("Pick pause, resume or stop.");
    try {
      const changed = await setCampaignStatus(id, status);
      if (!changed) return refused("The campaign already moved on. The page shows where it is now.");
      return done(status === "paused" ? "Paused. Nothing more goes until you resume." : status === "sending" ? "Resumed." : "Stopped. The addresses not sent yet get nothing.");
    } catch (e) {
      return migrationRefusal(e);
    }
  });
}
