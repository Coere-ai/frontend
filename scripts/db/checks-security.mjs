// Checks of migration 20261203000000_security_core (docs/security.md): the
// shared limiter, the kinds list as a foreign key, the writer and its
// automatic blocks, manual blocks and lifts, the 30 day address rule, the
// console's reader, and that a person can reach none of it. Runs on a
// database of its own, after every migration, then again over its rows.

import { as, check, equal, one, refused, rows } from "./harness.mjs";

const asServer = (db, fn) => as(db, "service_role", null, fn);
const KEY = "0123456789abcdef0123456789abcdef";
const KEY2 = "fedcba9876543210fedcba9876543210";

async function hit(db, bucket, key, max, windowSeconds, cost = 1) {
  return asServer(db, () => one(db, `hit ${bucket}`, "select public.rate_limit_hit($1, $2, $3, $4, $5)", [bucket, key, max, windowSeconds, cost]));
}

async function checkLimiter(db) {
  const first = await hit(db, "sign_in.ip", KEY, 2, 60);
  const second = await hit(db, "sign_in.ip", KEY, 2, 60);
  const third = await hit(db, "sign_in.ip", KEY, 2, 60);
  equal("a key gets its hits", [first.allowed, second.allowed], [true, true]);
  equal("and is refused past them", [third.allowed, third.hits], [false, 3]);
  check("a refusal says when to come back", third.retry_after >= 1 && third.retry_after <= 60, JSON.stringify(third));
  equal("another key is counted apart", (await hit(db, "sign_in.ip", KEY2, 2, 60)).allowed, true);
  equal("another bucket is counted apart", (await hit(db, "sign_up.ip", KEY, 2, 60)).allowed, true);
  equal("a read counts nothing", (await hit(db, "sign_in.ip", KEY, 2, 60, 0)).hits, 3);
  equal("a refund gives one back", (await hit(db, "sign_in.ip", KEY, 2, 60, -1)).hits, 2);
  equal("a refund never goes below zero", (await hit(db, "sign_in.ip", KEY2, 2, 60, -50)).hits, 0);
  await db.query("update public.rate_limits set window_start = now() - interval '2 minutes' where bucket = 'sign_in.ip' and key = $1", [KEY]);
  equal("a new window starts the count again", await hit(db, "sign_in.ip", KEY, 2, 60), { hits: 1, allowed: true, retry_after: 0 });
  equal("a weighted hit counts its weight", (await hit(db, "auto.test", KEY, 5, 60, 6)).allowed, false);

  await db.exec("begin");
  await refused(db, "a key that is not a hash is refused", "insert into public.rate_limits (bucket, key) values ('x', 'someone@example.com')", /rate_limits_key_hashed/);
  await db.exec("rollback");
  await db.exec("begin");
  await refused(db, "a bucket with odd characters is refused", "insert into public.rate_limits (bucket, key) values ('Sign In', $1)", /rate_limits_bucket_sane/, [KEY]);
  await db.exec("rollback");

  equal("a lift clears the key in every bucket", await asServer(db, () => one(db, "clear", "select public.rate_limit_clear($1)", [KEY])), 3);
}

async function checkKinds(db) {
  equal(
    "the kinds check is a foreign key to the list",
    await one(db, "fk", "select contype::text from pg_constraint where conname = 'security_events_kind_known'"),
    "f",
  );
  equal("the old kinds are all listed", await one(db, "old", "select count(*)::int from public.security_event_kinds where kind in ('sign_in','admin_set_username','memory_backup_on')"), 3);
  await db.exec("begin");
  await refused(db, "an unknown kind is still refused", "insert into public.security_events (kind) values ('nope')", /security_events_kind_known/);
  await db.exec("rollback");
  await db.exec("begin");
  await db.query("insert into public.security_event_kinds (kind) values ('later_kind') on conflict do nothing");
  const added = await rows(db, "added kind", "insert into public.security_events (kind) values ('later_kind') returning id");
  check("a later migration adds a kind with one insert", added?.length === 1);
  await db.exec("rollback");
}

async function note(db, kind, ip, o = {}) {
  return asServer(db, () =>
    one(db, `note ${kind}`, "select public.security_note($1, $2, $3, null, null, $4, $5, 'NZ', $6, $7)", [
      kind, ip, o.hash ?? "abcdef0123456789", o.route ?? "/wp-login.php", o.reason ?? "scanner path", o.weight ?? 1, o.auto ?? true,
    ]),
  );
}

async function checkWriterAndAutoBlocks(db) {
  equal("one event starts no block", await note(db, "scanner_probe", "203.0.113.7"), { blocked: false });
  equal(
    "the event keeps the address, route, reason and weight",
    await rows(db, "event", "select host(ip) as ip, route, reason, hits, country from public.security_events where kind = 'scanner_probe' order by id desc limit 1"),
    [{ ip: "203.0.113.7", route: "/wp-login.php", reason: "scanner path", hits: 1, country: "NZ" }],
  );
  equal("an address that does not parse is kept as null", (await note(db, "sign_in_failed", "not an ip", { route: "/sign-in" })).blocked, false);
  equal("and the row is still written", await one(db, "null ip", "select count(*)::int from public.security_events where kind = 'sign_in_failed' and ip is null"), 1);
  equal("a range is not an address", (await note(db, "sign_in_failed", "10.0.0.0/8")).blocked, false);
  equal("a kind with no rule never blocks", (await note(db, "sign_in", "203.0.113.50", { weight: 5000 })).blocked, false);
  // The site's own limiters throttle these already; a block would shut a whole school or office out of the site.
  for (const kind of ["rate_limited", "sign_in_failed", "token_rejected", "connect_refused"]) {
    equal(`${kind} never blocks an address, however many`, (await note(db, kind, "203.0.113.51", { weight: 10000 })).blocked, false);
  }

  equal("past the rule's hits the address is blocked", await note(db, "scanner_probe", "203.0.113.7", { weight: 25 }), { blocked: true });
  equal("the proxy's list holds it", await asServer(db, () => rows(db, "active", "select target from public.active_ip_blocks()")), [{ target: "203.0.113.7/32" }]);
  equal("for an hour", await one(db, "expiry", "select round(extract(epoch from expires_at - now()) / 60)::int from public.ip_blocks where source = 'auto'"), 60);
  equal("and the block is on the record", await one(db, "blocked event", "select count(*)::int from public.security_events where kind = 'ip_blocked' and host(ip) = '203.0.113.7'"), 1);
  equal("a blocked address is not blocked twice", (await note(db, "scanner_probe", "203.0.113.7", { weight: 100 })).blocked, false);
  equal("an allowed address is never blocked", (await note(db, "scanner_probe", "198.51.100.9", { weight: 10000, auto: false })).blocked, false);

  // Third automatic block in a week lasts a day.
  await db.query("update public.ip_blocks set expires_at = now() - interval '1 minute' where source = 'auto'");
  await db.query("insert into public.ip_blocks (target, source, expires_at, created_at) values ('203.0.113.7/32', 'auto', now() - interval '1 hour', now() - interval '2 days')");
  await db.query("delete from public.rate_limits where bucket like 'auto.%'");
  await note(db, "scanner_probe", "203.0.113.7", { weight: 25 });
  equal("a third automatic block in a week lasts a day", await one(db, "day", "select round(extract(epoch from max(expires_at) - now()) / 3600)::int from public.ip_blocks where source = 'auto'"), 24);

  await db.exec("begin");
  await refused(db, "a block of the whole internet is refused", "insert into public.ip_blocks (target) values ('0.0.0.0/0')", /ip_blocks_range_sane/);
  await db.exec("rollback");

  // The automatic counter's key is a salted hash, never the address or an unsalted md5 of it.
  const keys = await rows(db, "auto keys", "select key from public.rate_limits where bucket = 'auto.scanner_probe'");
  check("automatic counters are kept", keys?.length > 0);
  check("under a salted 64 character hash", keys?.every((k) => /^[0-9a-f]{64}$/.test(k.key)), JSON.stringify(keys));
  equal("not md5 of the address", await one(db, "md5", "select count(*)::int from public.rate_limits where key = md5('auto:203.0.113.7')"), 0);
}

async function checkIpv6Units(db) {
  for (let i = 1; i <= 21; i++) await note(db, "scanner_probe", `2001:db8:5:5::${i.toString(16)}`);
  equal("a probe from 21 addresses in one IPv6 /64 blocks the /64", await asServer(db, () => one(db, "v6", "select public.ip_is_blocked('2001:db8:5:5:ffff::1')")), true);
  equal("the block names the /64", await one(db, "v6 target", "select target::text from public.ip_blocks where source = 'auto' and family(target) = 6"), "2001:db8:5:5::/64");
  equal("the next /64 is open", await asServer(db, () => one(db, "v6 next", "select public.ip_is_blocked('2001:db8:5:6::1')")), false);
}

async function checkUnblockAndLiftClearCounters(db) {
  equal("an address is blocked automatically", (await note(db, "scanner_probe", "203.0.113.60", { weight: 25 })).blocked, true);
  const id = await one(db, "auto id", "select id from public.ip_blocks where source = 'auto' and target = '203.0.113.60/32' and lifted_at is null");
  equal("the operator unblocks it", await asServer(db, () => one(db, "unblock auto", "select public.security_unblock($1)", [id])), true);
  equal("its next probe does not block it again at once", (await note(db, "scanner_probe", "203.0.113.60")).blocked, false);
  equal("so no new block went in", await one(db, "no reblock", "select count(*)::int from public.ip_blocks where target = '203.0.113.60/32' and lifted_at is null"), 0);
  equal("a full rule's worth still blocks it", (await note(db, "scanner_probe", "203.0.113.60", { weight: 25 })).blocked, true);
  equal("for an hour, since the unblocked one does not count toward a day", await one(db, "after unblock", "select round(extract(epoch from max(expires_at) - now()) / 60)::int from public.ip_blocks where target = '203.0.113.60/32'"), 60);

  equal("another address is blocked automatically", (await note(db, "scanner_probe", "203.0.113.61", { weight: 25 })).blocked, true);
  await asServer(db, () => one(db, "lift auto", "select public.security_lift('ip', $1, '203.0.113.61', 'office', 24, '203.0.113.61')", [KEY]));
  equal("a lift lifts the block", await asServer(db, () => one(db, "lifted auto", "select public.ip_is_blocked('203.0.113.61')")), false);
  equal("and while it lasts no rule blocks the address", (await note(db, "scanner_probe", "203.0.113.61", { weight: 1000 })).blocked, false);

  equal("an IPv6 /64 is blocked automatically", (await note(db, "scanner_probe", "2001:db8:7:7::1", { weight: 25 })).blocked, true);
  const v6 = await one(db, "v6 id", "select id from public.ip_blocks where source = 'auto' and target = '2001:db8:7:7::/64' and lifted_at is null");
  await asServer(db, () => one(db, "unblock v6", "select public.security_unblock($1)", [v6]));
  equal("unblocking the /64 clears its counter too", (await note(db, "scanner_probe", "2001:db8:7:7::99")).blocked, false);
}

async function checkManualBlocksSurviveFlood(db) {
  await asServer(db, () => one(db, "manual forever", "select public.security_block('198.51.100.99', 'abuser', null)"));
  await db.query(`insert into public.ip_blocks (target, source, expires_at)
                  select ('2001:db8:' || to_hex(g / 65536) || ':' || to_hex(g % 65536) || '::/64')::cidr, 'auto', now() + interval '1 hour'
                    from generate_series(1, 10050) g`);
  const list = await asServer(db, () => rows(db, "flooded list", "select target from public.active_ip_blocks()"));
  check("a manual block stays on the proxy's list under 10000 newer automatic ones", list?.some((r) => r.target === "198.51.100.99/32"), String(list?.length));
  equal("automatic blocks are capped at 10000", list?.filter((r) => r.target.includes(":")).length, 10000);
  await db.query("delete from public.ip_blocks where target <<= '2001:db8::/32' and source = 'auto' and created_at > now() - interval '1 minute' and masklen(target) = 64 and target::text like '2001:db8:%' and target::text not in ('2001:db8:5:5::/64', '2001:db8:7:7::/64')");
}

async function checkUpkeep(db) {
  await db.query("update public.security_upkeep set forgot_at = now() - interval '2 hours'");
  check("upkeep runs when an hour has passed", (await asServer(db, () => one(db, "upkeep", "select public.security_upkeep()"))) >= 0);
  equal("and not again within the hour", await asServer(db, () => one(db, "upkeep again", "select public.security_upkeep()")), -1);
  await db.query("insert into public.rate_limits (bucket, key, window_start, hits) values ('old.thing', $1, now() - interval '9 days', 1) on conflict do nothing", [KEY2]);
  await db.query("insert into public.security_events (kind, created_at) values ('scanner_probe', now() - interval '91 days'), ('sign_in', now() - interval '91 days')");
  await asServer(db, () => one(db, "forget old", "select public.security_forget_old_ips(5000)"));
  equal("limiter rows past their window are cleared", await one(db, "old window", "select count(*)::int from public.rate_limits where bucket = 'old.thing'"), 0);
  equal("probe rows go after 90 days", await one(db, "old probe", "select count(*)::int from public.security_events where kind = 'scanner_probe' and created_at < now() - interval '90 days'"), 0);
  equal("account rows stay", await one(db, "old sign in", "select count(*)::int from public.security_events where kind = 'sign_in' and created_at < now() - interval '90 days'"), 1);
}

async function checkManualBlocksAndLifts(db) {
  const id = await asServer(db, () => one(db, "block", "select public.security_block('192.0.2.0/24', 'a scraper', 30)"));
  check("an operator blocks a range", typeof id === "number" || typeof id === "string");
  equal("an address in the range is blocked", await asServer(db, () => one(db, "in range", "select public.ip_is_blocked('192.0.2.77')")), true);
  equal("an address outside it is not", await asServer(db, () => one(db, "outside", "select public.ip_is_blocked('192.0.3.1')")), false);
  const again = await asServer(db, () => one(db, "block again", "select public.security_block('192.0.2.0/24', 'still a scraper', null)"));
  equal("blocking the same range again updates the block", String(again), String(id));
  equal("now until lifted", await one(db, "no expiry", "select expires_at is null from public.ip_blocks where id = $1", [id]), true);
  await db.exec("begin");
  await db.exec("set role service_role");
  await refused(db, "a target that is not an address is refused", "select public.security_block('drop table x', '', 10)", /not an address/);
  await db.exec("rollback");
  equal("unblock lifts it", await asServer(db, () => one(db, "unblock", "select public.security_unblock($1)", [id])), true);
  equal("a second unblock does nothing", await asServer(db, () => one(db, "unblock again", "select public.security_unblock($1)", [id])), false);
  equal("the range is open again", await asServer(db, () => one(db, "open", "select public.ip_is_blocked('192.0.2.77')")), false);

  await asServer(db, () => one(db, "manual one", "select public.security_block('198.51.100.20', '', 60)"));
  await hit(db, "sign_up.ip", KEY2, 3, 86400);
  const lift = await asServer(db, () => one(db, "lift", "select public.security_lift('ip', $1, '198.51.100.20', 'school network', 24, '198.51.100.20')", [KEY2]));
  check("an operator lifts an address", lift !== null);
  equal("the lift is live", await asServer(db, () => one(db, "lifted", "select public.security_lifted('ip', $1)", [KEY2])), true);
  equal("its limiter windows are gone", await one(db, "windows", "select count(*)::int from public.rate_limits where key = $1", [KEY2]), 0);
  equal("and its block is lifted", await asServer(db, () => one(db, "lift unblock", "select public.ip_is_blocked('198.51.100.20')")), false);
  equal("a device is not lifted by an address lift", await asServer(db, () => one(db, "device", "select public.security_lifted('device', $1)", [KEY2])), false);
  equal("ending the lift ends it", await asServer(db, () => one(db, "end", "select public.security_end_lift($1)", [lift])), true);
  equal("so it is no longer live", await asServer(db, () => one(db, "ended", "select public.security_lifted('ip', $1)", [KEY2])), false);
}

async function checkForget(db) {
  await db.query("update public.security_events set created_at = now() - interval '31 days' where host(ip) = '203.0.113.7' and kind = 'scanner_probe'");
  await db.query("update public.ip_blocks set lifted_at = now() - interval '31 days' where target = '192.0.2.0/24'");
  const changed = await asServer(db, () => one(db, "forget", "select public.security_forget_old_ips(5000)"));
  check("the 30 day rule changes rows", changed >= 2, String(changed));
  equal("old events lose the address", await one(db, "old ip", "select count(*)::int from public.security_events where kind = 'scanner_probe' and created_at < now() - interval '30 days' and ip is not null"), 0);
  equal("but keep the hash", await one(db, "old hash", "select count(*)::int from public.security_events where kind = 'scanner_probe' and created_at < now() - interval '30 days' and ip_hash is not null") > 0, true);
  equal("old lifted blocks are gone", await one(db, "old block", "select count(*)::int from public.ip_blocks where target = '192.0.2.0/24'"), 0);
}

async function checkReader(db) {
  await note(db, "sign_in_failed", "198.51.100.40", { route: "/sign-in", weight: 3 });
  await note(db, "sign_in", "198.51.100.40", { route: "/sign-in" });
  const ips = await asServer(db, () => rows(db, "ips", "select ip, hits::int, suspicious::int, kinds, blocked from public.admin_security_ips(now() - interval '1 day', 10)"));
  const row = ips?.find((r) => r.ip === "198.51.100.40");
  equal("the reader adds up an address", row && { hits: row.hits, suspicious: row.suspicious, kinds: row.kinds, blocked: row.blocked }, {
    hits: 4, suspicious: 3, kinds: { sign_in: 1, sign_in_failed: 3 }, blocked: false,
  });
  check("most suspicious first", ips && ips.every((r, i) => i === 0 || ips[i - 1].suspicious >= r.suspicious));
}

async function checkLocked(db) {
  await as(db, "authenticated", "00000000-0000-4000-8000-00000000000a", async () => {
    for (const sql of [
      "select public.rate_limit_hit('x', '0123456789abcdef', 1, 60, 1)",
      "select public.security_note('sign_in', '1.2.3.4')",
      "select public.security_block('1.2.3.4', '', 10)",
      "select * from public.active_ip_blocks()",
      "select * from public.admin_security_ips(now(), 10)",
      "select public.security_lift('ip', '0123456789abcdef', '', '', 1)",
      "select public.security_upkeep()",
    ]) {
      await refused(db, `a person cannot run ${sql.slice(7, 40)}`, sql, /permission denied/);
    }
    for (const table of ["rate_limits", "ip_blocks", "security_lifts", "security_event_kinds", "security_secret", "security_upkeep"]) {
      await refused(db, `a person cannot read ${table}`, `select * from public.${table}`, /permission denied/);
    }
  });
  await as(db, "anon", null, async () => {
    await refused(db, "a visitor cannot write an event", "select public.security_note('sign_in', '1.2.3.4')", /permission denied/);
  });
}

export async function checkSecurityCore(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  await checkLimiter(db);
  await checkKinds(db);
  await checkWriterAndAutoBlocks(db);
  await checkIpv6Units(db);
  await checkUnblockAndLiftClearCounters(db);
  await checkManualBlocksSurviveFlood(db);
  await checkManualBlocksAndLifts(db);
  await checkForget(db);
  await checkUpkeep(db);
  await checkReader(db);
  await checkLocked(db);

  // Every migration again over these rows, the base one with its kinds check
  // among them, keeps the rows of the new kinds and the foreign key.
  try {
    for (const file of sql) await db.exec(file);
    check("a rerun over rows of the new kinds works", true);
  } catch (error) {
    check("a rerun over rows of the new kinds works", false, error.message);
  }
  equal("a rerun keeps the salt", await one(db, "salt count", "select count(*)::int from public.security_secret"), 1);
  equal("the key is still a foreign key", await one(db, "fk after", "select contype::text from pg_constraint where conname = 'security_events_kind_known'"), "f");
  check("the new kinds' rows are kept", (await one(db, "kept", "select count(*)::int from public.security_events where kind in ('scanner_probe', 'ip_blocked', 'limit_lifted')")) > 0);
  await db.close();
}
