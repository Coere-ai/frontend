import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire, register } from "node:module";
import { after, before, describe, it } from "node:test";

import type { PGlite } from "@electric-sql/pglite";

// The readers run as on the server, against the real migrations in PGlite
// behind a stand in for supabase-js's rpc. `server-only` throws outside a
// server bundle, so it loads as an empty module here.
const local = createRequire(`${process.cwd()}/package.json`);
const serverOnly = local.resolve("server-only");
local.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;
register(
  `data:text/javascript,${encodeURIComponent(
    "export async function resolve(s, c, next) { return s === 'server-only' ? { url: 'data:text/javascript,', shortCircuit: true } : next(s, c); }",
  )}`,
);

type Answer = { data: unknown; error: { code?: string } | null };

let db: PGlite;
const NOW = Date.UTC(2026, 10, 30, 18);
const U = (n: number) => `00000000-0000-4000-8000-0000000c${String(n).padStart(4, "0")}`;

/** supabase-js's rpc over PGlite: named arguments, a set of rows, or one value for a scalar function. */
const rpcDb = {
  async rpc(fn: string, args: Record<string, unknown> = {}): Promise<Answer> {
    const names = Object.keys(args);
    try {
      await db.exec("set role service_role");
      const sql = `select * from public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")})`;
      const { rows, fields } = await db.query<Record<string, unknown>>(sql, names.map((n) => args[n]));
      const scalar = fields.length === 1 && fields[0].name === fn;
      const fix = (r: Record<string, unknown>) =>
        Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]));
      return { data: scalar ? rows[0]?.[fn] ?? null : rows.map(fix), error: null };
    } catch (error) {
      return { data: null, error: { code: (error as { code?: string }).code ?? "XX000" } };
    } finally {
      await db.exec("reset role");
    }
  },
};

const missing = { rpc: async (): Promise<Answer> => ({ data: null, error: { code: "PGRST202" } }) };

before(async () => {
  const { bootDatabase } = (await import("../../../scripts/db/harness.mjs")) as { bootDatabase: () => Promise<PGlite> };
  db = await bootDatabase();
  const dir = new URL("../../../supabase/migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) await db.exec(readFileSync(new URL(f, dir), "utf8"));
  for (let n = 1; n <= 3; n++) {
    await db.query("insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3::jsonb, now())", [U(n), `reader${n}@example.com`, JSON.stringify({ username: `reader_${n}` })]);
  }
  await db.query("update public.profiles set created_at = '2026-11-10 12:00Z'");
  await db.query("update public.growth_signups set created_at = '2026-11-10 12:00Z'");
  await db.query("update public.growth_signups set source = 'invite' where user_id = $1", [U(1)]);
  await db.query("insert into public.daily_totals (day, new_users) values ('2026-11-10', 3) on conflict (day) do update set new_users = 3");
  await db.query("insert into public.activity_daily_user (user_id, day, kind, uses) values ($1, '2026-11-30', 'extract_chat', 4)", [U(2)]);
  await db.query("insert into public.activity_daily (day, kind, ai, uses, tokens_saved, tokens_sent) values ('2026-11-20', 'extract_chat', 'claude', 6, 0, 0), ('2026-11-20', 'context_import', 'claude', 1, 1504, 400)");
  await db.query("insert into public.activity_measure_daily (day, kind, ai, runs, ms, chars, hist) values ('2026-11-20', 'chat_save', 'claude', 4, 2000, 800, '{0,0,4,0,0,0,0,0,0,0,0,0}')");
  await db.query(`insert into public.growth_invites (code, name, company, lang, grant_months, opens, uses, created_at) values ('AAAAAAAAAAAAAAAAAAAAA1', 'Maya Collins', 'Fernhill Creative', 'es', 3, 2, 1, '2026-11-15Z')`);
  await db.query(`insert into public.growth_invite_redemptions (invite_id, user_id, via) select id, $1, 'sign_up' from public.growth_invites`, [U(1)]);
  await db.query("insert into public.growth_installs (install_id, created_at, first_seen, uninstalled_at, uninstall_reason, uninstall_note, reason_at) values ('0193a9a2-7c41-7d3e-9b1a-000000000001', '2026-11-12Z', 'install', '2026-11-14Z', 'slow', 'Heavy', '2026-11-14Z')");
  for (let i = 0; i < 52; i++) {
    await db.query("insert into public.growth_referrals (referrer_user_id, code, status, created_at) values ($1, 'abcd2345', 'pending', '2026-11-11Z')", [U(3)]);
  }
});

after(async () => {
  await db?.close();
});

describe("the Growth reader", () => {
  it("answers typed figures from the database", async () => {
    const { loadGrowth } = await import("./growth");
    const g = await loadGrowth("30d", rpcDb, NOW);
    assert.equal(g.needsMigration, false);
    assert.equal(g.grain, "day");
    assert.equal(g.summary.from, "2026-11-01");
    assert.equal(g.summary.newUsers, 3);
    assert.equal(g.summary.usersTotal, 3);
    assert.equal(g.summary.active.dau, 1);
    assert.equal(g.summary.invites.created, 1);
    assert.equal(g.summary.tokens.timeSavedSeconds, 360);
    assert.equal(g.series.length, 30);
    assert.equal(g.series.find((p) => p.bucket === "2026-11-10")?.signupsInvite, 1);
    assert.deepEqual(g.sources.map((s) => [s.source, s.signups]), [["organic", 2], ["invite", 1]]);
    assert.deepEqual(g.funnel.map((f) => f.value), [0, 1, 0, 3, 0, 0, 0]);
    assert.equal(g.funnel[0].label, "Site visitors");
    const save = g.timings.find((t) => t.kind === "chat_save" && t.ai === "all");
    assert.deepEqual([save?.avgMs, save?.p50Ms, save?.charsPerRun], [500, 375, 200]);
    assert.deepEqual(g.aiBreakdown[0], { ai: "claude", name: g.aiBreakdown[0].name, chatsSaved: 6, memorySent: 1, tokensSaved: 1504, chatSaveP50Ms: 375, extractPerChatP50Ms: null });
  });

  it("reads all time by month from the first account's day", async () => {
    const { loadGrowth } = await import("./growth");
    const g = await loadGrowth("all", rpcDb, NOW);
    assert.equal(g.grain, "month");
    assert.equal(g.summary.from, "2026-11-10");
    assert.deepEqual(g.series.map((p) => p.bucket), ["2026-11-01"]);
  });

  it("pages the referrals 50 at a time", async () => {
    const { loadReferrals } = await import("./growth");
    const first = await loadReferrals(null, null, rpcDb);
    assert.equal(first.rows.length, 50);
    assert.ok(first.next);
    const second = await loadReferrals("pending", first.next, rpcDb);
    assert.equal(second.rows.length, 2);
    assert.equal(second.next, null);
    assert.equal(first.rows[0].referrerUsername, "reader_3");
  });

  it("says the migration is needed before it runs", async () => {
    const { loadGrowth, loadReferrals } = await import("./growth");
    const g = await loadGrowth("7d", missing, NOW);
    assert.equal(g.needsMigration, true);
    assert.deepEqual([g.series, g.funnel, g.summary.newUsers], [[], [], 0]);
    assert.equal((await loadReferrals(null, null, missing)).needsMigration, true);
  });

  it("throws an error's code alone for anything else", async () => {
    const { loadGrowth } = await import("./growth");
    const broken = { rpc: async (): Promise<Answer> => ({ data: null, error: { code: "57014" } }) };
    await assert.rejects(loadGrowth("7d", broken, NOW), /admin_growth_summary failed \(57014\)/);
  });
});

describe("the Retention reader", () => {
  it("answers typed figures from the database", async () => {
    const { loadRetention } = await import("./retention");
    const r = await loadRetention("30d", 8, rpcDb, NOW);
    assert.equal(r.needsMigration, false);
    assert.equal(r.summary.d1.eligible, 3);
    assert.equal(r.summary.installs.made, 1);
    assert.equal(r.summary.uninstalls.count, 1);
    assert.deepEqual(r.cohorts.map((c) => c.cohort), ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"]);
    assert.deepEqual(r.cohorts.filter((c) => c.size > 0).map((c) => [c.cohort, c.size, c.active[3]]), [["2026-11-09", 3, 1]]);
    assert.deepEqual(r.reasons, [{ reason: "slow", label: "Slowed the browser", uninstalls: 1, withNote: 1 }]);
    assert.deepEqual(r.notes.map((n) => n.note), ["Heavy"]);
    assert.ok(r.weekly.length >= 5);
    assert.equal(r.weekly.find((w) => w.week === "2026-11-09")?.uninstalls, 1);
  });

  it("says the migration is needed before it runs", async () => {
    const { loadRetention } = await import("./retention");
    const r = await loadRetention("30d", 12, missing, NOW);
    assert.equal(r.needsMigration, true);
    assert.deepEqual(r.cohorts, []);
  });
});

describe("the invites reader", () => {
  it("lists invites with their link, status and who used them", async () => {
    const { loadInvites } = await import("./invites");
    const { invites, site, needsMigration } = await loadInvites(rpcDb);
    assert.equal(needsMigration, false);
    assert.equal(site, "https://www.coere.ai");
    assert.equal(invites[0].link, "https://www.coere.ai/welcome/AAAAAAAAAAAAAAAAAAAAA1");
    assert.deepEqual([invites[0].status, invites[0].lang, invites[0].grantMonths, invites[0].company], ["redeemed", "es", 3, "Fernhill Creative"]);
    assert.equal(invites[0].redemptions[0].username, "reader_1");
    assert.equal((await loadInvites(missing)).needsMigration, true);
  });
});
