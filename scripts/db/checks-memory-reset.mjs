// Checks of section M of 20261212000000_dev_round.sql (docs/accounts.md
// 8.3, 8.12; docs/admin.md, Users): an admin's Reset memory deletes one
// account's memory row and keyed call answers, gives it the free first build
// again and stamps the reset, and keeps its spend, usage, holds, batches,
// devices, plan and settings, and every other account whole. A second reset
// within a minute is refused. The extension's word that it applied a reset
// is kept only for the newest stamp. Neither API role can call either
// function or read the two columns. Every check that writes is rolled back.

import { A, B } from "./checks-accounts.mjs";
import { as, check, equal, one, refused, rows } from "./harness.mjs";

const asServer = (db, fn) => as(db, "service_role", null, fn);
const key = (n) => `m${String(n).padStart(42, "0")}`;
const BODY = "c".repeat(64);

/** What a reset must keep, per account, as one comparable line. */
async function kept(db, who) {
  const counts = await rows(
    db,
    `kept rows of ${who}`,
    `select
       (select count(*)::int from public.usage_events where user_id = $1) as usage_events,
       (select coalesce(sum(cost_micros), 0)::bigint::text from public.usage_monthly where user_id = $1) as month_cost,
       (select coalesce(cost_micros, 0)::bigint::text from public.user_totals where user_id = $1) as lifetime_cost,
       (select count(*)::int from public.spend_holds where user_id = $1) as holds,
       (select count(*)::int from public.ai_batches where user_id = $1) as batches,
       (select count(*)::int from public.devices where user_id = $1 and revoked_at is null) as devices,
       (select count(*)::int from public.user_settings where user_id = $1) as settings,
       (select plan_id from public.profiles where id = $1) as plan,
       (select status from public.profiles where id = $1) as status`,
    [who],
  );
  return JSON.stringify(counts?.[0] ?? null);
}

export async function checkMemoryReset(db) {
  equal(
    "the reset columns exist",
    await one(db, "columns", "select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name in ('memory_reset_at', 'memory_reset_applied_at')"),
    2,
  );
  equal("the reset kind is listed and not suspicious", await one(db, "kind", "select count(*)::int from public.security_event_kinds where kind = 'admin_reset_memory' and not suspicious"), 1);

  const deviceA = await one(db, "a device of A", "select id::text from public.devices where user_id = $1 and revoked_at is null limit 1", [A]);
  const deviceB = await one(db, "a device of B", "select id::text from public.devices where user_id = $1 limit 1", [B]);
  check("A and B have devices for the reset checks", typeof deviceA === "string" && typeof deviceB === "string");
  if (typeof deviceA !== "string" || typeof deviceB !== "string") return;

  await db.exec("begin");
  // Both accounts hold a memory copy, keyed call answers, spend, a hold, a batch, settings and a finished first build.
  for (const [who, device, n] of [
    [A, deviceA, 1],
    [B, deviceB, 2],
  ]) {
    await db.query("delete from public.memory_files where user_id = $1", [who]);
    await db.query(
      `insert into public.memory_files (user_id, object_path, index_path, bytes, index_bytes, digest, memories, entities, links, chats, device_id)
       values ($1, $4, $5, 4096, 512, $2, 12, 6, 3, 4, $3)`,
      [who, String(n).repeat(64), device, `${who}/memory.coere`, `${who}/index.json`],
    );
    await db.query("select public.set_memory_totals($1)", [who]);
    await db.query(
      "insert into public.call_replay (user_id, device_id, call_key, body_sha256, state, sealed, expires_at) values ($1, $2, $3, $4, 'done', '\\x01', now() + interval '1 day')",
      [who, device, key(n), BODY],
    );
    await db.query("select public.record_usage($1, $2, 'message', 'claude-sonnet-5-5', 1000, 200, 0, 0, 250000, 200, 900, $3)", [who, device, `req_reset_${n}`]);
    await db.query("insert into public.spend_holds (user_id, amount_micros, expected_micros, expires_at) values ($1, 300000, 90000, now() + interval '5 minutes')", [who]);
    await db.query("insert into public.ai_batches (id, user_id, request_count, reserved_micros) values ($1, $2, 3, 900000)", [`msgbatch_reset_${n}`, who]);
    await db.query("insert into public.user_settings (user_id, settings) values ($1, '{}') on conflict (user_id) do nothing", [who]);
    await db.query("update public.profiles set first_build_at = now() - interval '2 days', first_build_mark_micros = 0 where id = $1", [who]);
  }
  const keptA = await kept(db, A);
  const keptB = await kept(db, B);
  const memoriesB = await one(db, "B's memories", "select memories from public.user_totals where user_id = $1", [B]);

  equal("the reset answers ok", await asServer(db, () => one(db, "reset A", "select public.reset_account_memory($1)", [A])), "ok");
  equal("A's memory row is gone", await one(db, "A file", "select count(*)::int from public.memory_files where user_id = $1", [A]), 0);
  equal("A's keyed call answers are gone", await one(db, "A replay", "select count(*)::int from public.call_replay where user_id = $1", [A]), 0);
  equal("A's memory totals are zero", await one(db, "A memories", "select memories from public.user_totals where user_id = $1", [A]), 0);
  equal("A's free first build is open again", await one(db, "A first build", "select first_build_at is null from public.profiles where id = $1", [A]), true);
  equal(
    "A's first build mark counts only spend from now on",
    await one(db, "A mark", "select (p.first_build_mark_micros = t.cost_micros) from public.profiles p join public.user_totals t on t.user_id = p.id where p.id = $1", [A]),
    true,
  );
  equal("A has a reset stamp", await one(db, "A stamp", "select memory_reset_at is not null from public.profiles where id = $1", [A]), true);
  equal("A's reset waits for the extension", await one(db, "A applied", "select memory_reset_applied_at is null from public.profiles where id = $1", [A]), true);
  equal("A keeps its spend, usage, holds, batches, devices, settings, plan and status", await kept(db, A), keptA);
  equal("B is untouched", await kept(db, B), keptB);
  equal("B keeps its memory row", await one(db, "B file", "select count(*)::int from public.memory_files where user_id = $1", [B]), 1);
  equal("B keeps its keyed call answers", await one(db, "B replay", "select count(*)::int from public.call_replay where user_id = $1", [B]), 1);
  equal("B keeps its memory totals", await one(db, "B memories", "select memories from public.user_totals where user_id = $1", [B]), memoriesB);
  equal("B keeps its finished first build", await one(db, "B first build", "select first_build_at is not null from public.profiles where id = $1", [B]), true);
  equal("B has no reset stamp", await one(db, "B stamp", "select memory_reset_at is null from public.profiles where id = $1", [B]), true);

  equal("a second reset within a minute is refused", await asServer(db, () => one(db, "reset A again", "select public.reset_account_memory($1)", [A])), "too_soon");
  equal("an unknown account is not found", await asServer(db, () => one(db, "reset nobody", "select public.reset_account_memory($1)", ["00000000-0000-4000-8000-0000000000ff"])), "not_found");

  const stamp = await one(db, "A stamp", "select memory_reset_at::text from public.profiles where id = $1", [A]);
  equal("an older stamp is not recorded", await asServer(db, () => one(db, "old ack", "select public.memory_reset_applied($1, $2::timestamptz - interval '1 hour')", [A, stamp])), false);
  equal("so the reset still waits", await one(db, "A applied", "select memory_reset_applied_at is null from public.profiles where id = $1", [A]), true);
  equal("another account's ack records nothing", await asServer(db, () => one(db, "B ack", "select public.memory_reset_applied($1, $2::timestamptz)", [B, stamp])), false);
  // The extension sends the stamp back as a JavaScript ISO time: milliseconds only.
  equal(
    "the stamp to the millisecond is recorded",
    await asServer(db, () => one(db, "ack", "select public.memory_reset_applied($1, date_trunc('milliseconds', $2::timestamptz))", [A, stamp])),
    true,
  );
  equal("the reset is applied", await one(db, "A applied", "select memory_reset_applied_at is not null from public.profiles where id = $1", [A]), true);

  // A minute later a new reset waits for the extension again.
  await db.query("update public.profiles set memory_reset_at = now() - interval '2 minutes' where id = $1", [A]);
  equal("a reset a minute later goes", await asServer(db, () => one(db, "reset A later", "select public.reset_account_memory($1)", [A])), "ok");
  equal("and waits for the extension again", await one(db, "A applied", "select memory_reset_applied_at is null from public.profiles where id = $1", [A]), true);
  await db.exec("rollback");

  for (const role of ["anon", "authenticated"]) {
    await as(db, role, role === "authenticated" ? A : null, async () => {
      await refused(db, `${role} cannot reset memory`, "select public.reset_account_memory($1)", /permission denied/, [A]);
      await refused(db, `${role} cannot mark a reset applied`, "select public.memory_reset_applied($1, now())", /permission denied/, [A]);
    });
  }
  await as(db, "authenticated", A, async () => {
    await refused(db, "a person cannot read their reset stamp", "select memory_reset_at from public.profiles where id = $1", /permission denied/, [A]);
    await refused(db, "or when it was applied", "select memory_reset_applied_at from public.profiles where id = $1", /permission denied/, [A]);
  });
}
