"use server";

import { adminAction, check, done, refused, type AdminResult } from "@/lib/admin/action";
import { CONTACT_STATUSES, CONTACT_STATUS_LABEL, type ContactStatus } from "@/lib/admin/requests-rows";
import { supabase } from "@/lib/supabase";

/**
 * The Inbox's one change (docs/admin.md, Requests): a contact request's
 * status. Opening a new one marks it Read. Checks the admin session and the
 * admin write limit, and logs an error's code only.
 */

const GONE = "That request is gone. Reload the page.";

export async function setContactStatus(rawId: number, rawStatus: string): Promise<AdminResult> {
  return adminAction("setContactStatus", async () => {
    const id = Number(rawId);
    if (!Number.isSafeInteger(id) || id < 1) return refused(GONE);
    if (!(CONTACT_STATUSES as readonly string[]).includes(rawStatus)) return refused("Pick New, Read, Replied or Archived.");
    const status = rawStatus as ContactStatus;
    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { status, updated_at: now };
    if (status === "read") patch.read_at = now;
    if (status === "replied") patch.replied_at = now;
    const { data, error } = await supabase().from("contact_requests").update(patch).eq("id", id).select("id");
    check(error, "contact_requests update");
    return data?.length ? done(`Marked ${CONTACT_STATUS_LABEL[status]}.`) : refused(GONE);
  });
}
