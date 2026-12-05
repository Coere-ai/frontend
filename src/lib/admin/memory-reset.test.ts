import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { GONE, NEEDS_MIGRATION, NOT_CONFIRMED, RESET_LINES, RESET_STATUS_WORDS, resetReason, resetStatus, resetTitle, runMemoryReset, TOO_SOON, type ResetDeps } from "./memory-reset";

const MAYA = "6f1d7a52-1c1e-4f0b-9a55-0b8d7c0e5a11";
const OTHER = "0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f";
const ORG = "4a1e2b3c-5d6e-4f70-8a9b-0c1d2e3f4a5b";

/** Stand ins that record every account each step was called with. */
function deps(answer: Awaited<ReturnType<ResetDeps["reset"]>> = "ok", known = true) {
  const calls: Array<[string, string, string | null]> = [];
  const d: ResetDeps = {
    read: async (id) => (calls.push(["read", id, null]), known ? { id, username: "maya", orgId: ORG } : null),
    reset: async (id) => (calls.push(["reset", id, null]), answer),
    removeFiles: async (id, org) => void calls.push(["files", id, org]),
    log: async (id) => void calls.push(["log", id, null]),
  };
  return { d, calls };
}

describe("the reset action", () => {
  test("touches only the account it names, in order: read, the rows, the files, the event", async () => {
    const { d, calls } = deps();
    const r = await runMemoryReset({ userId: MAYA, confirm: true }, d);
    assert.deepEqual(r, { ok: true, notice: "Memory reset for maya. Waiting for the extension." });
    assert.deepEqual(calls, [
      ["read", MAYA, null],
      ["reset", MAYA, null],
      ["files", MAYA, ORG],
      ["log", MAYA, null],
    ]);
    assert.ok(calls.every(([, id]) => id !== OTHER));
  });

  test("runs only with an explicit confirm", async () => {
    for (const confirm of [undefined, false, "true", 1]) {
      const { d, calls } = deps();
      assert.deepEqual(await runMemoryReset({ userId: MAYA, confirm }, d), { ok: false, error: NOT_CONFIRMED });
      assert.equal(calls.length, 0);
    }
  });

  test("refuses an id that is not one, and an account that is gone, before any write", async () => {
    for (const userId of ["", "maya", `${MAYA}x`, 42, null]) {
      const { d, calls } = deps();
      assert.deepEqual(await runMemoryReset({ userId, confirm: true }, d), { ok: false, error: GONE });
      assert.equal(calls.length, 0);
    }
    const { d, calls } = deps("ok", false);
    assert.deepEqual(await runMemoryReset({ userId: MAYA, confirm: true }, d), { ok: false, error: GONE });
    assert.deepEqual(calls.map(([step]) => step), ["read"]);
  });

  test("a refused database step removes no file and logs nothing", async () => {
    for (const [answer, error] of [
      ["too_soon", TOO_SOON],
      ["not_found", GONE],
      ["missing", NEEDS_MIGRATION],
    ] as const) {
      const { d, calls } = deps(answer);
      assert.deepEqual(await runMemoryReset({ userId: MAYA, confirm: true }, d), { ok: false, error });
      assert.deepEqual(calls.map(([step]) => step), ["read", "reset"]);
    }
  });

  test("the logged reason holds the action and the id, never an email", () => {
    assert.equal(resetReason(MAYA), `Memory reset by an admin: account ${MAYA}`);
    assert.doesNotMatch(resetReason(MAYA), /@/);
  });
});

describe("what the screens say", () => {
  test("two short lines: what goes and what stays, spend and usage among what stays", () => {
    assert.equal(RESET_LINES.length, 2);
    assert.match(RESET_LINES[0]!, /^Goes: /);
    assert.match(RESET_LINES[1]!, /^Stays: .*spend and usage\.$/);
    for (const l of [...RESET_LINES, ...Object.values(RESET_STATUS_WORDS), resetTitle({ id: MAYA, username: "maya" })]) {
      assert.doesNotMatch(l, /[–—·]|please/i);
    }
  });

  test("the status: none, waiting for the extension, then applied", () => {
    assert.equal(resetStatus(null), "none");
    assert.equal(resetStatus({ at: null, appliedAt: null }), "none");
    assert.equal(resetStatus({ at: "2026-12-04T10:00:00.000Z", appliedAt: null }), "waiting");
    assert.equal(resetStatus({ at: "2026-12-04T10:00:00.000Z", appliedAt: "2026-12-04T10:05:00.000Z" }), "applied");
    assert.equal(RESET_STATUS_WORDS.waiting, "Memory reset, waiting for the extension");
    assert.equal(RESET_STATUS_WORDS.applied, "Reset applied");
  });
});

describe("the server's side keeps money and other accounts", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  const fn = () => {
    const sql = read("supabase/migrations/20261212000000_dev_round.sql");
    const start = sql.indexOf("create or replace function public.reset_account_memory");
    return sql.slice(start, sql.indexOf("$$;", start));
  };

  test("reset_account_memory deletes only the memory row and the keyed call answers, scoped to the one account", () => {
    const body = fn();
    const deletes = [...body.matchAll(/delete from public\.(\w+) where (\w+) = p_user/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(deletes, [
      ["memory_files", "user_id"],
      ["call_replay", "user_id"],
    ]);
    assert.equal((body.match(/delete from/g) ?? []).length, 2);
    for (const kept of ["usage_events", "usage_monthly", "usage_daily", "user_totals", "spend_holds", "ai_batches", "devices", "user_settings", "growth_"]) {
      assert.doesNotMatch(body, new RegExp(`(delete from|update|truncate)\\s+public\\.${kept}`), kept);
    }
    assert.match(body, /where id = p_user;/);
    assert.match(body, /perform public\.reset_first_build\(p_user\);/);
  });

  test("file 17's T15c keeps those steps and adds only thin v4's memory, keyed calls, waiting page writes, sends, receipts, run and lease, scoped to the one account", () => {
    const sql = read("supabase/migrations/20261213000000_thin_v4.sql");
    const start = sql.indexOf("create or replace function public.reset_account_memory");
    assert.ok(start > 0);
    const body = sql.slice(start, sql.indexOf("$$;", start));
    const deletes = [...body.matchAll(/delete from public\.(\w+) where (\w+) = p_user/g)].map((m) => m[1]);
    assert.deepEqual(deletes, ["memory_files", "call_replay", "memory_stores", "cloud_call_replay", "memory_page_calls"]);
    // The five above, and importing's sends and receipts, each behind its table's check.
    assert.equal((body.match(/delete from/g) ?? []).length, 7);
    const updates = [...body.matchAll(/update public\.(\w+)/g)].map((m) => m[1]);
    assert.deepEqual(updates, ["build_runs", "account_leases", "profiles"]);
    // Five deletes and the run and lease updates, each naming the account.
    assert.equal((body.match(/where user_id = p_user/g) ?? []).length, 7);
    for (const kept of ["chats", "chat_chunks", "chat_libraries", "chat_tombstones", "build_events", "build_steps", "usage_events", "user_totals", "spend_holds", "ai_batches", "devices", "user_settings"]) {
      assert.doesNotMatch(body, new RegExp(`(delete from|update|truncate)\\s+public\\.${kept}\\b`), kept);
    }
    assert.match(body, /stop_class = 'memory_reset'/);
    for (const t of ["cloud_context_sends", "cloud_context_receipts"]) {
      assert.match(body, new RegExp(`to_regclass\\('public\\.${t}'\\) is not null then\\s+execute 'delete from public\\.${t} where user_id = \\$1' using p_user;`), t);
    }
    assert.match(body, /perform public\.reset_first_build\(p_user\);/);
  });

  test("the action sits behind adminAction with its own limit and writes admin_reset_memory", () => {
    const admin = read("src/app/(app)/admin/users/actions.ts");
    const body = admin.slice(admin.indexOf("export async function resetMemory"));
    assert.match(body, /return adminAction\(\s*"resetMemory"/);
    assert.match(body, /\{ limit: "admin_memory_reset\.ip" \}/);
    assert.match(body, /logSecurityEvent\("admin_reset_memory", \{ userId, headers: hdrs, route: "\/admin", reason: resetReason\(userId\) \}\)/);
  });
});
