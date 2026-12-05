"use server";

import { headers } from "next/headers";

import { deleteAccount as removeAccount } from "@/lib/account/delete-account";
import { adminAction, check, done, refused, type AdminResult } from "@/lib/admin/action";
import { deletionReason, runAdminDeletion } from "@/lib/admin/account-deletion";
import { readDeletionWho } from "@/lib/admin/deletion-preview";
import { isUuid } from "@/lib/admin/http";
import { LIMIT_COLUMNS, LIMIT_KINDS, readAccountLimits } from "@/lib/admin/limit-input";
import { fullResetReason, runFullReset } from "@/lib/admin/full-reset";
import { removeAccountFiles, removeMemoryAndLiveFiles, type FolderStore } from "@/lib/admin/full-reset-files";
import { resetReason, runMemoryReset } from "@/lib/admin/memory-reset";
import { removeMemoryFiles } from "@/lib/memory/user-memory";
import { setUsername as writeUsername } from "@/lib/account/username";
import { normalizeUsername, passwordProblem, usernameProblem } from "@/lib/auth/identity";
import { logSecurityEvent } from "@/lib/security/events";
import { supabase } from "@/lib/supabase";

/**
 * What the operator changes on an account: its plan, its own dollar
 * limits (daily, first build, monthly and lifetime), its free first build,
 * suspend or restore, revoking every device, and a new password or
 * username for a person who forgot theirs or has none, resetting its
 * memory or everything, making it a developer account or an ordinary one again, and
 * deleting the account. Each re-checks the admin session and writes only the one
 * account it names.
 */

const NO_ACCOUNT = "That account is gone. Reload the page.";

export async function setPlan(userId: string, form: FormData): Promise<AdminResult> {
  return adminAction("setPlan", async () => {
    const plan = String(form.get("plan") ?? "");
    if (!isUuid(userId) || !/^[a-z0-9_-]{1,40}$/.test(plan)) return refused(NO_ACCOUNT);
    const db = supabase();
    const { data: known } = await db.from("plans").select("id").eq("id", plan).maybeSingle();
    if (!known) return refused("That plan does not exist.");
    // A free plan an invite or an admin gave ends here, so it never puts the account back later.
    const ended = await db.rpc("growth_end_grant", { p_user: userId, p_reason: "replaced" });
    if (ended.error && ended.error.code !== "PGRST202" && ended.error.code !== "42883") check(ended.error, "growth_end_grant");
    const { data, error } = await db.from("profiles").update({ plan_id: plan, updated_at: new Date().toISOString() }).eq("id", userId).select("id");
    check(error, "profiles update");
    return data?.length ? done("Plan changed.") : refused(NO_ACCOUNT);
  });
}

/** Blank stores null, which means the plan's limit. */
export async function setLimits(userId: string, form: FormData): Promise<AdminResult> {
  return adminAction("setLimits", async () => {
    if (!isUuid(userId)) return refused(NO_ACCOUNT);
    const input = readAccountLimits((name) => form.get(name));
    if (!input.ok) return refused(input.error);
    const row: Record<string, number | string | null> = { updated_at: new Date().toISOString() };
    for (const kind of LIMIT_KINDS) row[LIMIT_COLUMNS[kind]] = input.limits[kind];
    const { data, error } = await supabase().from("profiles").update(row).eq("id", userId).select("id");
    check(error, "profiles update");
    return data?.length ? done("Limits saved.") : refused(NO_ACCOUNT);
  });
}

/**
 * Gives the account its free first build again: the daily limit waits for
 * its next finished memory build, and the first build allowance counts only
 * what it spends from now on (reset_first_build).
 */
export async function resetFirstBuild(userId: string): Promise<AdminResult> {
  return adminAction("resetFirstBuild", async () => {
    if (!isUuid(userId)) return refused(NO_ACCOUNT);
    const { data, error } = await supabase().rpc("reset_first_build", { p_user: userId });
    check(error, "reset_first_build");
    return data === true ? done("The free first build is available again.") : refused(NO_ACCOUNT);
  });
}

/** A suspended account's devices stop working at their next request; restoring lets them back. */
export async function setStatus(userId: string, status: string): Promise<AdminResult> {
  return adminAction("setStatus", async () => {
    if (!isUuid(userId) || (status !== "active" && status !== "suspended")) return refused(NO_ACCOUNT);
    const { data, error } = await supabase().from("profiles").update({ status, updated_at: new Date().toISOString() }).eq("id", userId).select("id");
    check(error, "profiles update");
    if (!data?.length) return refused(NO_ACCOUNT);
    return done(status === "suspended" ? "Account suspended." : "Account restored.");
  });
}

export async function revokeAllDevices(userId: string): Promise<AdminResult> {
  return adminAction("revokeAllDevices", async () => {
    if (!isUuid(userId)) return refused(NO_ACCOUNT);
    const { data, error } = await supabase()
      .from("devices")
      .update({ revoked_at: new Date().toISOString(), revoked_reason: "admin" })
      .eq("user_id", userId)
      .is("revoked_at", null)
      .select("id");
    check(error, "devices update");
    const count = data?.length ?? 0;
    if (count > 0) await logSecurityEvent("device_revoked", { userId, headers: await headers() });
    return done(count === 0 ? "No device was connected." : `Revoked ${count} ${count === 1 ? "device" : "devices"}.`);
  });
}

/**
 * Makes an account a developer account, or an ordinary one again
 * (docs/admin.md 15). A developer account sees the extension's developer
 * views: AI cost, the speed benchmark, the token and time figures and
 * Restart onboarding. The extension reads the flag from GET /api/v1/account
 * when its dashboard opens, so the change shows there the next time it
 * does. Before migration 20261212000000_dev_round there is no column, and
 * the action says so. The event is `admin_set_developer`, naming the
 * account, with the reason "on" or "off".
 */
export async function setDeveloper(userId: string, on: boolean): Promise<AdminResult> {
  return adminAction("setDeveloper", async () => {
    if (!isUuid(userId) || typeof on !== "boolean") return refused(NO_ACCOUNT);
    const { data, error } = await supabase().from("profiles").update({ developer: on, updated_at: new Date().toISOString() }).eq("id", userId).select("id");
    if (error?.code === "42703") return refused("Developer accounts need the dev round's SQL (file 16). Run it, then try again.");
    check(error, "profiles update");
    if (!data?.length) return refused(NO_ACCOUNT);
    await logSecurityEvent("admin_set_developer", { userId, headers: await headers(), route: "/admin", reason: on ? "on" : "off" });
    return done(on ? "Developer account on. Its developer views show the next time its dashboard opens." : "Developer account off. Its developer views go the next time its dashboard opens.");
  });
}

/**
 * Sets a new password for a person who forgot theirs and asked through the
 * contact email: coere.ai sends no reset email. The operator tells the
 * person the password some other way, and the person changes it on
 * /account. Written with the secret key. Supabase signs every web session
 * of the account out; the account's Coere browsers stay connected until
 * Revoke every device. The event, `admin_set_password`, names the account
 * and tells the operator's reset from the person's own change.
 */
export async function setPassword(userId: string, form: FormData): Promise<AdminResult> {
  return adminAction("setPassword", async () => {
    if (!isUuid(userId)) return refused(NO_ACCOUNT);
    const password = String(form.get("password") ?? "");
    const problem = passwordProblem(password);
    if (problem) return refused(problem);
    const { error } = await supabase().auth.admin.updateUserById(userId, { password });
    if (error?.status === 404 || error?.code === "user_not_found") return refused(NO_ACCOUNT);
    if (error?.code === "weak_password") return refused("Pick a stronger password.");
    check(error, "auth password update");
    await logSecurityEvent("admin_set_password", { userId, headers: await headers() });
    return done("Password set. Tell the person, and ask them to change it on their account page. If someone else had the account, revoke every device too.");
  });
}

/**
 * Sets the username of an account, for one that has none (made before
 * accounts had usernames) or a person who forgot theirs. Unique, like the
 * person's own change on /account; the placeholder email stays as it was.
 * The event is `admin_set_username`, naming the account.
 */
export async function setUsername(userId: string, form: FormData): Promise<AdminResult> {
  return adminAction("setUsername", async () => {
    if (!isUuid(userId)) return refused(NO_ACCOUNT);
    const raw = String(form.get("username") ?? "").slice(0, 64);
    const name = normalizeUsername(raw);
    if (!name) return refused(usernameProblem(raw) ?? "Use only letters, numbers and underscores.");
    const result = await writeUsername(userId, name);
    if (result === "taken") return refused("That username is taken.");
    if (result === "unchanged") return done(`${name} is already this account's username.`);
    await logSecurityEvent("admin_set_username", { userId, headers: await headers() });
    return done(`Username set to ${name}. Tell the person to sign in with it.`);
  });
}

/**
 * Deletes an account for good (docs/admin.md 5). `confirm` must be `true`:
 * the admin saw what goes and pressed Delete account, or answered y.
 * The deletion is the self service one (src/lib/account/delete-account.ts),
 * so it leaves the same state as the person's own Delete account, with the
 * same rule: the only admin of an organization is refused until another
 * member is made an admin. Counted against the console's tighter write
 * limit. The event is `account_deleted` at route /admin, its reason naming
 * the admin action and the account id; never the email.
 *
 * The page, the terminal, the quick security panel and the AI assistant
 * all call this one action. GET /api/admin/users/<id>/deletion says first
 * what goes.
 */
export async function deleteAccount(input: { userId: string; confirm: true }): Promise<AdminResult> {
  return adminAction(
    "deleteAccount",
    async () => {
      const hdrs = await headers();
      return runAdminDeletion(input ?? { userId: "", confirm: false }, {
        read: readDeletionWho,
        remove: removeAccount,
        log: (userId) => logSecurityEvent("account_deleted", { headers: hdrs, route: "/admin", reason: deletionReason(userId) }),
      });
    },
    { limit: "admin_security.ip" },
  );
}

const MISSING_FN = new Set(["PGRST202", "42883"]);

/**
 * Resets one account's memory (docs/admin.md 5.2) so its first build can
 * start over when a build broke and the person cannot restart it. `confirm`
 * must be `true`: the admin saw what goes and pressed Reset memory,
 * answered y, or chose Allow on the assistant's card. The database step
 * (reset_account_memory) deletes the memory row and the keyed call
 * answers, and once migration 17 ran also thin v4's live memory row,
 * keyed calls and waiting page writes, stops an active run and ends its lease, gives the free
 * first build again and stamps the reset in one transaction; the Storage
 * files (the copy and the live memory files) and the organization part go
 * after it. Saved chats, spend, usage, holds and batches stay. The extension wipes its own memory
 * when it next reads the account. A second reset within a minute is
 * refused, and the action counts against its own limit of 10 an hour per
 * address on top of the admin write limit. The event is
 * `admin_reset_memory`, naming the account; never the email.
 *
 * The page, the terminal and the AI assistant all call this one action.
 */
export async function resetMemory(input: { userId: string; confirm: true }): Promise<AdminResult> {
  return adminAction(
    "resetMemory",
    async () => {
      const hdrs = await headers();
      const db = supabase();
      return runMemoryReset(input ?? { userId: "", confirm: false }, {
        read: async (userId) => {
          const [profile, member] = await Promise.all([
            db.from("profiles").select("id, username").eq("id", userId).maybeSingle<{ id: string; username: string | null }>(),
            db.from("org_members").select("org_id").eq("user_id", userId).maybeSingle<{ org_id: string }>(),
          ]);
          check(profile.error, "profiles read");
          check(member.error, "org_members read");
          return profile.data ? { id: profile.data.id, username: profile.data.username, orgId: member.data?.org_id ?? null } : null;
        },
        reset: async (userId) => {
          const { data, error } = await db.rpc("reset_account_memory", { p_user: userId });
          if (error && MISSING_FN.has(error.code ?? "")) return "missing";
          check(error, "reset_account_memory");
          return data === "ok" || data === "not_found" || data === "too_soon" ? data : "not_found";
        },
        removeFiles: (userId, orgId) => removeMemoryAndLiveFiles({ removeMemoryFiles, bucket: folderStore }, userId, orgId),
        log: (userId) => logSecurityEvent("admin_reset_memory", { userId, headers: hdrs, route: "/admin", reason: resetReason(userId) }),
      });
    },
    { limit: "admin_memory_reset.ip" },
  );
}

/** One bucket through the secret key, as clearFolder takes it. A failed list answers nothing, so a bucket that is not there yet removes nothing. */
function folderStore(name: "memory" | "chats"): FolderStore {
  const bucket = () => supabase().storage.from(name);
  return {
    list: async (folder) => {
      const { data, error } = await bucket().list(folder, { limit: 1000 });
      return error || !data ? [] : data.map((f) => ({ name: f.name, id: f.id ?? null }));
    },
    remove: async (paths) => {
      const { error } = await bucket().remove(paths);
      if (error) console.error("storage remove failed", error.name);
    },
  };
}

/**
 * Resets everything of one account (docs/admin.md 5.3) so the person starts
 * over like a fresh install: onboarding, saving chats and building memory
 * again. `confirm` must be `true`: the admin saw what goes and pressed
 * Reset everything, answered y, or chose Allow on the assistant's card.
 * The database step (reset_account_everything) does what Reset memory's
 * does, deletes the account's thin v4 chat, memory and build rows where
 * those tables exist, and stamps the reset, in one transaction; the
 * Storage files (the memory copy, the live memory files, every chat body)
 * and the organization part go after it. Spend, usage, holds, batches,
 * the account, sign in, plan, grants, devices, settings and the security
 * log stay. The extension wipes its saved chats, memory and first run when
 * it next reads the account. A second reset within a minute is refused,
 * and the action counts against its own limit of 10 an hour per address on
 * top of the admin write limit. The event is `admin_reset_everything`,
 * naming the account; never the email.
 *
 * The page, the terminal and the AI assistant all call this one action.
 */
export async function resetEverything(input: { userId: string; confirm: true }): Promise<AdminResult> {
  return adminAction(
    "resetEverything",
    async () => {
      const hdrs = await headers();
      const db = supabase();
      return runFullReset(input ?? { userId: "", confirm: false }, {
        read: async (userId) => {
          const [profile, member] = await Promise.all([
            db.from("profiles").select("id, username").eq("id", userId).maybeSingle<{ id: string; username: string | null }>(),
            db.from("org_members").select("org_id").eq("user_id", userId).maybeSingle<{ org_id: string }>(),
          ]);
          check(profile.error, "profiles read");
          check(member.error, "org_members read");
          return profile.data ? { id: profile.data.id, username: profile.data.username, orgId: member.data?.org_id ?? null } : null;
        },
        reset: async (userId) => {
          const { data, error } = await db.rpc("reset_account_everything", { p_user: userId });
          if (error && MISSING_FN.has(error.code ?? "")) return "missing";
          check(error, "reset_account_everything");
          return data === "ok" || data === "not_found" || data === "too_soon" ? data : "not_found";
        },
        removeFiles: (userId, orgId) => removeAccountFiles({ removeMemoryFiles, bucket: folderStore }, userId, orgId),
        log: (userId) => logSecurityEvent("admin_reset_everything", { userId, headers: hdrs, route: "/admin", reason: fullResetReason(userId) }),
      });
    },
    { limit: "admin_full_reset.ip" },
  );
}
