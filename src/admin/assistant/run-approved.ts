"use client";

import type { Proposal } from "@/lib/admin/assistant/protocol";

import { saveTemplate, sendSavedTemplateCheck, startCampaign } from "@/app/(app)/admin/email/campaign-actions";
import type { AdminResult } from "@/lib/admin/action";

import type { Actions } from "../terminal/run";

const OFFLINE: AdminResult = { ok: false, error: "That did not reach the server. Try again." };

/**
 * What Allow does on an approval card: the panel's own server action for
 * the change, called from the browser with the admin's session, exactly as
 * the terminal and the pages call it. Each action checks the session again,
 * counts against the admin write limits and logs as it does on its page.
 * The model never calls these; only the admin's click does.
 */

function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

export async function runApproved(p: Proposal, actions: Actions): Promise<{ ok: boolean; notice: string; link?: string }> {
  const r = p.run;
  const out = await (async () => {
    switch (r.kind) {
      case "delete_account":
        return actions.deleteAccount({ userId: r.userId, confirm: true });
      case "reset_memory":
        return actions.resetMemory({ userId: r.userId, confirm: true });
      case "reset_everything":
        return actions.resetEverything({ userId: r.userId, confirm: true });
      case "set_account_status":
        return actions.setStatus(r.userId, r.status);
      case "block_address":
        return actions.blockAddress(form({ target: r.target, for: r.minutes, reason: r.reason }));
      case "unblock_address":
        return actions.unblockAddress(r.blockId);
      case "revoke_invite":
        return actions.revokeInvite(r.inviteId);
      case "void_referral":
        return actions.voidReferral(r.referralId, form({ note: r.note }));
      case "restore_referral":
        return actions.restoreReferral(r.referralId);
      case "create_invite":
        return actions.createInvite(form(r.fields));
      case "approve_access":
        return actions.approveAccess([r.requestId], { months: r.months, via: "assistant" });
      case "save_email_template":
        return saveTemplate({ ...r.fields, id: r.fields.id || null }).catch(() => OFFLINE);
      case "send_email_check":
        return sendSavedTemplateCheck(r.templateId, r.to).catch(() => OFFLINE);
      case "start_email_campaign": {
        // confirm is what the admin typed on the card; count is what the card showed.
        const started = await startCampaign({ templateId: r.templateId, audience: r.audience, confirm: r.confirm, count: r.count }).catch(() => OFFLINE);
        // It sends while the Send tab is open: that tab carries on any campaign still sending.
        return started.ok ? { ...started, notice: `${started.notice} Open Email, Send to watch it go; it sends while that tab is open.` } : started;
      }
    }
  })();
  if (!out.ok) return { ok: false, notice: out.error };
  const link = "link" in out && typeof out.link === "string" ? out.link : undefined;
  return { ok: true, notice: out.notice, link };
}
