import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { clearFolder, removeAccountFiles, removeMemoryAndLiveFiles, type FolderStore, type StorageEntry } from "./full-reset-files";
import {
  FULL_RESET_LINES,
  FULL_RESET_STATUS_WORDS,
  fullResetReason,
  fullResetStatus,
  fullResetTitle,
  GONE,
  NEEDS_MIGRATION,
  NOT_CONFIRMED,
  runFullReset,
  TOO_SOON,
  type FullResetDeps,
} from "./full-reset";

const MAYA = "6f1d7a52-1c1e-4f0b-9a55-0b8d7c0e5a11";
const OTHER = "0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f";
const ORG = "4a1e2b3c-5d6e-4f70-8a9b-0c1d2e3f4a5b";

/** Stand ins that record every account each step was called with. */
function deps(answer: Awaited<ReturnType<FullResetDeps["reset"]>> = "ok", known = true) {
  const calls: Array<[string, string, string | null]> = [];
  const d: FullResetDeps = {
    read: async (id) => (calls.push(["read", id, null]), known ? { id, username: "maya", orgId: ORG } : null),
    reset: async (id) => (calls.push(["reset", id, null]), answer),
    removeFiles: async (id, org) => void calls.push(["files", id, org]),
    log: async (id) => void calls.push(["log", id, null]),
  };
  return { d, calls };
}

describe("the full reset action", () => {
  test("touches only the account it names, in order: read, the rows, the files, the event", async () => {
    const { d, calls } = deps();
    const r = await runFullReset({ userId: MAYA, confirm: true }, d);
    assert.deepEqual(r, { ok: true, notice: "Everything reset for maya. Waiting for the extension." });
    assert.deepEqual(calls, [
      ["read", MAYA, null],
      ["reset", MAYA, null],
      ["files", MAYA, ORG],
      ["log", MAYA, null],
    ]);
    assert.ok(calls.every(([, id]) => id !== OTHER));
  });

  test("an id is read in lower case, so the database and the files name the same account", async () => {
    const { d, calls } = deps();
    await runFullReset({ userId: ` ${MAYA.toUpperCase()} `, confirm: true }, d);
    assert.ok(calls.every(([, id]) => id === MAYA));
  });

  test("runs only with an explicit confirm", async () => {
    for (const confirm of [undefined, false, "true", 1, "yes"]) {
      const { d, calls } = deps();
      assert.deepEqual(await runFullReset({ userId: MAYA, confirm }, d), { ok: false, error: NOT_CONFIRMED });
      assert.equal(calls.length, 0);
    }
  });

  test("refuses an id that is not one, and an account that is gone, before any write", async () => {
    for (const userId of ["", "maya", `${MAYA}x`, 42, null]) {
      const { d, calls } = deps();
      assert.deepEqual(await runFullReset({ userId, confirm: true }, d), { ok: false, error: GONE });
      assert.equal(calls.length, 0);
    }
    const { d, calls } = deps("ok", false);
    assert.deepEqual(await runFullReset({ userId: MAYA, confirm: true }, d), { ok: false, error: GONE });
    assert.deepEqual(calls.map(([step]) => step), ["read"]);
  });

  test("a refused database step removes no file and logs nothing", async () => {
    for (const [answer, error] of [
      ["too_soon", TOO_SOON],
      ["not_found", GONE],
      ["missing", NEEDS_MIGRATION],
    ] as const) {
      const { d, calls } = deps(answer);
      assert.deepEqual(await runFullReset({ userId: MAYA, confirm: true }, d), { ok: false, error });
      assert.deepEqual(calls.map(([step]) => step), ["read", "reset"]);
    }
  });

  test("the logged reason holds the action and the id, never an email", () => {
    assert.equal(fullResetReason(MAYA), `Everything reset by an admin: account ${MAYA}`);
    assert.doesNotMatch(fullResetReason(MAYA), /@/);
  });
});

describe("what the screens say", () => {
  test("two short lines: what goes (chats, memory, choices, onboarding) and what stays (spend and usage among it)", () => {
    assert.equal(FULL_RESET_LINES.length, 2);
    assert.match(FULL_RESET_LINES[0]!, /^Goes: every saved chat and the memory/);
    assert.match(FULL_RESET_LINES[0]!, /forgotten facts, blocked topics and left out chats/);
    assert.match(FULL_RESET_LINES[0]!, /opens onboarding/);
    assert.match(FULL_RESET_LINES[1]!, /^Stays: the account, sign in, plan, devices, settings, spend and usage\.$/);
    for (const l of [...FULL_RESET_LINES, ...Object.values(FULL_RESET_STATUS_WORDS), fullResetTitle({ id: MAYA, username: "maya" })]) {
      assert.doesNotMatch(l, /[–—·]|please/i);
    }
    assert.equal(fullResetTitle({ id: MAYA, username: null }), `Reset everything of ${MAYA}?`);
  });

  test("the status: none, waiting for the extension, then applied", () => {
    assert.equal(fullResetStatus(null), "none");
    assert.equal(fullResetStatus({ at: null, appliedAt: null }), "none");
    assert.equal(fullResetStatus({ at: "2026-12-05T10:00:00.000Z", appliedAt: null }), "waiting");
    assert.equal(fullResetStatus({ at: "2026-12-05T10:00:00.000Z", appliedAt: "2026-12-05T10:05:00.000Z" }), "applied");
    assert.equal(FULL_RESET_STATUS_WORDS.waiting, "Everything reset, waiting for the extension");
    assert.equal(FULL_RESET_STATUS_WORDS.applied, "Reset applied");
  });
});

/** A bucket in memory: paths to nothing, listed a folder at a time as Storage does, at most `page` names a list. */
function bucket(paths: string[], page = 1000) {
  const files = new Set(paths);
  const removed: string[][] = [];
  const store: FolderStore = {
    list: async (folder) => {
      const seen = new Map<string, StorageEntry>();
      for (const p of files) {
        if (!p.startsWith(`${folder}/`)) continue;
        const [head, ...rest] = p.slice(folder.length + 1).split("/");
        seen.set(head!, { name: head!, id: rest.length ? null : `id-${p}` });
      }
      return [...seen.values()].slice(0, page);
    },
    remove: async (ps) => {
      removed.push(ps);
      for (const p of ps) files.delete(p);
    },
  };
  return { store, files, removed };
}

describe("the account's files", () => {
  test("clearFolder empties a folder and the folders below it, a page at a time, and nothing else", async () => {
    const b = bucket([`${MAYA}/a.json.gz`, `${MAYA}/b.json.gz`, `${MAYA}/raw/c.json`, `${MAYA}/staged/x/d.json`, `${OTHER}/e.json.gz`, `${MAYA}x/f.json.gz`], 1);
    assert.equal(await clearFolder(b.store, MAYA), 4);
    assert.deepEqual([...b.files].sort(), [`${OTHER}/e.json.gz`, `${MAYA}x/f.json.gz`]);
    assert.equal(await clearFolder(b.store, MAYA), 0, "a second run finds nothing");
  });

  test("a bucket that is not there yet (a list that fails answers nothing) removes nothing", async () => {
    const removed: string[][] = [];
    assert.equal(await clearFolder({ list: async () => [], remove: async (p) => void removed.push(p) }, MAYA), 0);
    assert.deepEqual(removed, []);
  });

  test("removeAccountFiles: the memory copy and organization part, the live memory files, then the chats folder, all of one account", async () => {
    const memory = bucket([`${MAYA}/memory.coere`, `${MAYA}/live/1.db`, `${MAYA}/live/2.db`, `${OTHER}/live/1.db`]);
    const chats = bucket([`${MAYA}/k1.json.gz`, `${MAYA}/raw/k1.json`, `${OTHER}/k2.json.gz`]);
    const steps: string[] = [];
    await removeAccountFiles(
      {
        removeMemoryFiles: async (id, org) => void steps.push(`memory ${id} ${org}`),
        bucket: (name) => (steps.push(name), name === "memory" ? memory.store : chats.store),
      },
      MAYA,
      ORG,
    );
    assert.deepEqual(steps, [`memory ${MAYA} ${ORG}`, "memory", "chats"]);
    // The memory copy itself is removeMemoryFiles' to remove, as Reset memory does.
    assert.deepEqual([...memory.files].sort(), [`${OTHER}/live/1.db`, `${MAYA}/memory.coere`]);
    assert.deepEqual([...chats.files], [`${OTHER}/k2.json.gz`]);
  });
});

describe("Reset memory's files", () => {
  test("removeMemoryAndLiveFiles: the memory copy and organization part, then the live memory files; chats stay", async () => {
    const memory = bucket([`${MAYA}/memory.coere`, `${MAYA}/live/1-1.db`, `${OTHER}/live/1-1.db`]);
    const steps: string[] = [];
    await removeMemoryAndLiveFiles(
      {
        removeMemoryFiles: async (id, org) => void steps.push(`memory ${id} ${org}`),
        bucket: (name) => (steps.push(name), memory.store),
      },
      MAYA,
      null,
    );
    assert.deepEqual(steps, [`memory ${MAYA} null`, "memory"]);
    assert.deepEqual([...memory.files].sort(), [`${OTHER}/live/1-1.db`, `${MAYA}/memory.coere`]);
  });
});

describe("the server's side keeps money and other accounts", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  const fn = () => {
    const sql = read("supabase/migrations/20261214000000_full_reset.sql");
    const start = sql.indexOf("create or replace function public.reset_account_everything");
    return sql.slice(start, sql.indexOf("$$;", start));
  };

  test("reset_account_everything deletes only memory, chat and build rows, scoped to the one account", () => {
    const body = fn();
    const deletes = [...body.matchAll(/delete from public\.(\w+) where (\w+) = p_user/g)].map((m) => m[1]);
    assert.deepEqual(deletes, ["memory_files", "call_replay"]);
    const thin = body.match(/array\[([^\]]+)\]/)?.[1]?.match(/'(\w+)'/g)?.map((t) => t.slice(1, -1));
    assert.deepEqual(thin, ["memory_page_calls", "cloud_context_sends", "cloud_context_receipts", "memory_stores", "build_live_events", "build_events", "build_steps", "build_runs", "chat_chunks", "chats", "chat_projects", "chat_tombstones", "cloud_call_replay"]);
    assert.match(body, /execute format\('delete from public\.%I where user_id = \$1', v_table\) using p_user;/);
    assert.match(body, /to_regclass\('public\.' \|\| v_table\) is not null/);
    for (const kept of ["usage_events", "usage_monthly", "usage_daily", "user_totals", "spend_holds", "ai_batches", "devices", "user_settings", "security_events", "app_sessions", "app_tickets", "growth_", "auth\\.users"]) {
      assert.doesNotMatch(body, new RegExp(`(delete from|update|truncate)\\s+public\\.${kept}`), kept);
      assert.doesNotMatch(body, new RegExp(`'${kept}'`), kept);
    }
    assert.match(body, /where id = p_user;/);
    assert.match(body, /perform public\.reset_first_build\(p_user\);/);
  });

  test("the action sits behind adminAction with its own limit and writes admin_reset_everything", () => {
    const admin = read("src/app/(app)/admin/users/actions.ts");
    const body = admin.slice(admin.indexOf("export async function resetEverything"));
    assert.match(body, /return adminAction\(\s*"resetEverything"/);
    assert.match(body, /\{ limit: "admin_full_reset\.ip" \}/);
    assert.match(body, /db\.rpc\("reset_account_everything", \{ p_user: userId \}\)/);
    assert.match(body, /logSecurityEvent\("admin_reset_everything", \{ userId, headers: hdrs, route: "\/admin", reason: fullResetReason\(userId\) \}\)/);
  });

  test("Allow on the assistant's card runs the same action with an explicit confirm", () => {
    const run = read("src/admin/assistant/run-approved.ts");
    assert.match(run, /case "reset_everything":\s*return actions\.resetEverything\(\{ userId: r\.userId, confirm: true \}\);/);
  });
});
