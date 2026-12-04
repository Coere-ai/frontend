"use server";

import { adminAction, check, done, refused, type AdminResult } from "@/lib/admin/action";
import { supabase } from "@/lib/supabase";

/**
 * The Dev page's one change (docs/admin.md, Dev): resolve a group of
 * browser errors, or open it again. A resolved group that is reported
 * again opens by itself and says Came back. Checks the admin session and
 * the admin write limit, and logs an error's code only.
 */

const GONE = "That error is gone. Reload the page.";

export async function setDevErrorStatus(rawFingerprint: string, rawStatus: string): Promise<AdminResult> {
  return adminAction("setDevErrorStatus", async () => {
    const fingerprint = String(rawFingerprint);
    if (!/^[0-9a-f]{16}$/.test(fingerprint)) return refused(GONE);
    if (rawStatus !== "open" && rawStatus !== "resolved") return refused("Pick Resolve or Reopen.");
    const { data, error } = await supabase().rpc("dev_error_set_status", { p_fingerprint: fingerprint, p_status: rawStatus });
    check(error, "dev_error_set_status");
    if (data !== true) return refused(GONE);
    return done(rawStatus === "resolved" ? "Resolved." : "Reopened.");
  });
}
