"use server";

import { adminAction, check, done, refused, type AdminResult } from "@/lib/admin/action";
import { HIRING_STATUSES, HIRING_STATUS_LABEL, type HiringStatus } from "@/lib/admin/requests-rows";
import { cleanInput } from "@/lib/requests/fields";
import { RESUME_BUCKET } from "@/lib/requests/store";
import { supabase } from "@/lib/supabase";

/**
 * What the team does on /admin/hiring (docs/admin.md, Requests): move an
 * application through its statuses, keep notes on it, or delete it with its
 * resume. Each checks the admin session and the admin write limit, and logs
 * an error's code only.
 */

const GONE = "That application is gone. Reload the page.";
const idOf = (raw: unknown): number | null => {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

export async function setApplicationStatus(rawId: number, rawStatus: string): Promise<AdminResult> {
  return adminAction("setApplicationStatus", async () => {
    const id = idOf(rawId);
    if (!id) return refused(GONE);
    if (!(HIRING_STATUSES as readonly string[]).includes(rawStatus)) return refused("Pick New, Reviewing, Interview, Offer or Rejected.");
    const status = rawStatus as HiringStatus;
    const { data, error } = await supabase().from("job_applications").update({ status, updated_at: new Date().toISOString() }).eq("id", id).select("id");
    check(error, "job_applications update");
    return data?.length ? done(`Moved to ${HIRING_STATUS_LABEL[status]}.`) : refused(GONE);
  });
}

export async function saveApplicationNotes(rawId: number, rawNotes: string): Promise<AdminResult> {
  return adminAction("saveApplicationNotes", async () => {
    const id = idOf(rawId);
    if (!id) return refused(GONE);
    const notes = cleanInput(rawNotes, true);
    if (notes.length > 4000) return refused("Keep the notes to 4,000 characters.");
    const { data, error } = await supabase().from("job_applications").update({ notes: notes || null, updated_at: new Date().toISOString() }).eq("id", id).select("id");
    check(error, "job_applications update");
    return data?.length ? done("Notes saved.") : refused(GONE);
  });
}

/** Deletes the application and its resume, as a person may ask. A file left behind goes with the hourly upkeep. */
export async function deleteApplication(rawId: number): Promise<AdminResult> {
  return adminAction("deleteApplication", async () => {
    const id = idOf(rawId);
    if (!id) return refused(GONE);
    const { data, error } = await supabase().from("job_applications").delete().eq("id", id).select("resume_path");
    check(error, "job_applications delete");
    const path = data?.[0]?.resume_path;
    if (!path) return refused(GONE);
    const removed = await supabase().storage.from(RESUME_BUCKET).remove([String(path)]);
    if (removed.error) console.error("[admin] resume remove failed; the upkeep removes it within the hour");
    return done("Deleted the application and its resume.");
  });
}
