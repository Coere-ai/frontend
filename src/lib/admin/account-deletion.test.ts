import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { accountName, deleteQuestion, deletionReason, GONE, LAST_ADMIN, NOT_CONFIRMED, refusalFor, removalLines, runAdminDeletion, type DeletionDeps } from "./account-deletion";

const ID = "6f1d7a52-1c1e-4f0b-9a55-0b8d7c0e5a11";
const MAYA = { id: ID, username: "maya" };

describe("the question", () => {
  test("names the account by username, else display name, else id", () => {
    assert.equal(deleteQuestion({ id: ID, username: "maya", displayName: "Maya Collins" }), "Delete maya? [y/N]");
    assert.equal(accountName({ id: ID, username: null, displayName: "Maya Collins" }), "Maya Collins");
    assert.equal(accountName({ id: ID, username: null, displayName: null }), ID);
  });
});

describe("what a deletion says", () => {
  test("names the account, its devices and its organization", () => {
    const lines = removalLines({ id: ID, username: "maya", displayName: "Maya Collins", liveDevices: 2, org: { name: "Fernhill Creative", role: "member", admins: 1, members: 3 } });
    assert.equal(lines[0], `Deletes maya (${ID}) for good.`);
    assert.ok(lines.includes("Its 2 live devices are disconnected."));
    assert.ok(lines.includes("It leaves Fernhill Creative, and its part of the shared memory goes."));
    assert.ok(removalLines({ id: ID, username: null, displayName: null, liveDevices: 1, org: null }).includes("Its 1 live device is disconnected."));
    for (const l of lines) assert.doesNotMatch(l, /[–—]/);
  });

  test("follows the self delete's rule: only the last admin is refused", () => {
    assert.equal(refusalFor(null), null);
    assert.equal(refusalFor({ name: "Fernhill Creative", role: "member", admins: 1, members: 4 }), null);
    assert.equal(refusalFor({ name: "Fernhill Creative", role: "admin", admins: 2, members: 4 }), null);
    assert.equal(refusalFor({ name: "Fernhill Creative", role: "admin", admins: 1, members: 4 }), LAST_ADMIN);
    // The self delete refuses the last admin even alone in the organization, so the admin delete does too.
    assert.equal(refusalFor({ name: "Fernhill Creative", role: "admin", admins: 1, members: 1 }), LAST_ADMIN);
  });

  test("the logged reason holds the action and the id, never the email", () => {
    assert.equal(deletionReason(ID), `Deleted by an admin: account ${ID}`);
    assert.doesNotMatch(deletionReason(ID), /@/);
  });
});

function deps(o: { who?: typeof MAYA | null; remove?: Awaited<ReturnType<DeletionDeps["remove"]>> } = {}) {
  const calls: string[] = [];
  const d: DeletionDeps = {
    read: async (id) => (calls.push(`read ${id}`), o.who === undefined ? MAYA : o.who),
    remove: async (id) => (calls.push(`remove ${id}`), o.remove ?? { ok: true }),
    log: async (id) => (calls.push(`log ${deletionReason(id)}`), true),
  };
  return { d, calls };
}

describe("the admin delete's steps", () => {
  test("an explicit confirm runs the self service deletion, then logs the event", async () => {
    const { d, calls } = deps();
    const r = await runAdminDeletion({ userId: ID, confirm: true }, d);
    assert.deepEqual(r, { ok: true, notice: "Deleted maya." });
    assert.deepEqual(calls, [`read ${ID}`, `remove ${ID}`, `log Deleted by an admin: account ${ID}`]);
  });

  test("anything but confirm: true deletes nothing, reads nothing and logs nothing", async () => {
    for (const confirm of [false, "maya", "true", 1, null, undefined, "y"]) {
      const { d, calls } = deps();
      assert.deepEqual(await runAdminDeletion({ userId: ID, confirm }, d), { ok: false, error: NOT_CONFIRMED });
      assert.deepEqual(calls, [], String(confirm));
    }
  });

  test("a missing account or a bad id reaches nothing", async () => {
    const gone = deps({ who: null });
    assert.deepEqual(await runAdminDeletion({ userId: ID, confirm: true }, gone.d), { ok: false, error: GONE });
    assert.deepEqual(gone.calls, [`read ${ID}`]);
    for (const userId of ["", "maya", "1; drop", null, 7]) {
      const bad = deps();
      assert.deepEqual(await runAdminDeletion({ userId, confirm: true }, bad.d), { ok: false, error: GONE });
      assert.deepEqual(bad.calls, []);
    }
  });

  test("the last admin refusal from the deletion is passed on and not logged", async () => {
    const { d, calls } = deps({ remove: { ok: false, reason: "last_admin" } });
    assert.deepEqual(await runAdminDeletion({ userId: ID, confirm: true }, d), { ok: false, error: LAST_ADMIN });
    assert.ok(!calls.some((c) => c.startsWith("log")));
  });
});

describe("an admin delete leaves the state a self delete leaves", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

  test("both server actions call the one deletion in src/lib/account/delete-account.ts", () => {
    const self = read("src/app/[lang]/(site)/account/actions.ts");
    const admin = read("src/app/(app)/admin/users/actions.ts");
    assert.match(self, /import \{ deleteAccount \} from "@\/lib\/account\/delete-account";/);
    assert.match(self, /await deleteAccount\(user\.id\)/);
    assert.match(admin, /import \{ deleteAccount as removeAccount \} from "@\/lib\/account\/delete-account";/);
    assert.match(admin, /remove: removeAccount,/);
    // Both write account_deleted, which Retention counts as a deleted account.
    assert.match(self, /logSecurityEvent\("account_deleted"/);
    assert.match(admin, /logSecurityEvent\("account_deleted", \{ headers: hdrs, route: "\/admin", reason: deletionReason\(userId\) \}\)/);
  });

  test("the admin delete sits behind adminAction with the console's tighter write limit", () => {
    const admin = read("src/app/(app)/admin/users/actions.ts");
    const body = admin.slice(admin.indexOf("export async function deleteAccount"));
    assert.match(body, /return adminAction\(\s*"deleteAccount"/);
    assert.match(body, /\{ limit: "admin_security\.ip" \}/);
  });
});
