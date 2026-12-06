// Checks of migration 20261215000000_device_accounts (docs/accounts.md 3.2):
// up to 3 live accounts per browser from site_settings, a deleted account
// frees its place, and a device lift starts the browser again from zero.
// Runs on a database of its own, after every migration, then again over
// its rows.

import { as, check, equal, one } from "./harness.mjs";

const asServer = (db, fn) => as(db, "service_role", null, fn);
const DEVICE = "dddddddddddddddddddddddddddddddd";
const OTHER = "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const U = [1, 2, 3, 4, 5].map((n) => `00000000-0000-4000-8000-0000000000d${n}`);

const claim = (db, key, user, lifted = false) => asServer(db, () => one(db, "claim", "select public.device_sign_up_claim($1, $2, $3)", [key, user, lifted]));
const taken = (db, key) => asServer(db, () => one(db, "taken", "select public.device_sign_up_taken($1)", [key]));
const count = (db, key) => one(db, "accounts", "select coalesce((select accounts from public.device_sign_ups where device_key = $1), 0)", [key]);
const users = (db) => db.query(`insert into auth.users (id, email) select id::uuid, id || '@example.com' from unnest($1::text[]) as id on conflict do nothing`, [U]);
const drop = (db, user) => db.query("delete from auth.users where id = $1", [user]);

export async function checkDeviceAccounts(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  await users(db);

  equal("the limit is 3 by default", await asServer(db, () => one(db, "limit", "select public.device_sign_up_limit()")), 3);
  equal("a first account is made", await claim(db, DEVICE, U[0]), true);
  equal("one account does not fill the browser", await taken(db, DEVICE), false);
  equal("a second is made", await claim(db, DEVICE, U[1]), true);
  equal("a third is made", await claim(db, DEVICE, U[2]), true);
  equal("then the browser is full", await taken(db, DEVICE), true);
  equal("a fourth is refused", await claim(db, DEVICE, U[3]), false);
  equal("the count says three", await count(db, DEVICE), 3);

  await drop(db, U[2]);
  equal("a deleted account frees its place", [await count(db, DEVICE), await taken(db, DEVICE)], [2, false]);
  equal("and another may be made", await claim(db, DEVICE, U[3]), true);
  for (const u of [U[0], U[1], U[3]]) await drop(db, u);
  equal("with every account deleted the device row goes", await one(db, "rows", "select count(*)::int from public.device_sign_ups where device_key = $1", [DEVICE]), 0);
  await users(db);

  await db.query(`update public.site_settings set value = '{"max": 1}' where key = 'sign_up.device_accounts'`);
  equal("the setting changes the limit", await claim(db, OTHER, U[0]), true);
  equal("one is the limit now", await claim(db, OTHER, U[1]), false);
  equal("a lifted device may make more", await claim(db, OTHER, U[1], true), true);
  await asServer(db, () => one(db, "lift", "select public.security_lift('device', $1, 'eeeeeeee', 'test', 24)", [OTHER]));
  equal("a lift starts the browser again from zero", [await count(db, OTHER), await taken(db, OTHER)], [0, false]);
  equal("its accounts stay", await one(db, "users", "select count(*)::int from auth.users where id = any($1::uuid[])", [[U[0], U[1]]]), 2);
  await db.query(`update public.site_settings set value = '{"max": "lots"}' where key = 'sign_up.device_accounts'`);
  equal("a setting that is not a number falls back to 3", await asServer(db, () => one(db, "limit", "select public.device_sign_up_limit()")), 3);
  await db.query(`update public.site_settings set value = '{"max": 3}' where key = 'sign_up.device_accounts'`);

  equal("a new claim after the lift is made", await claim(db, OTHER, U[2]), true);
  try {
    for (const file of sql) await db.exec(file);
    check("a rerun over the device rows works", true);
  } catch (error) {
    check("a rerun over the device rows works", false, error.message);
  }
  equal("a rerun keeps the count", await count(db, OTHER), 1);
  equal("a rerun keeps the setting", await asServer(db, () => one(db, "limit", "select public.device_sign_up_limit()")), 3);
  await db.close();
}

/** A database from before this file: a device whose only account was deleted is freed when it runs. */
export async function checkDeviceAccountsUpgrade(bootDatabase, sql, index) {
  const db = await bootDatabase();
  for (const file of sql.slice(0, index)) await db.exec(file);
  await users(db);
  await db.query("insert into public.device_sign_ups (device_key, user_id, accounts) values ($1, $2, 2), ($3, $4, 1)", [DEVICE, U[0], OTHER, U[1]]);
  await drop(db, U[1]);
  await db.exec(sql[index]);
  equal("a device with no account left loses its mark", await one(db, "gone", "select count(*)::int from public.device_sign_ups where device_key = $1", [OTHER]), 0);
  equal("a device with a live account keeps it, counted right", await count(db, DEVICE), 1);
  await drop(db, U[0]);
  equal("and is freed when that account goes", await count(db, DEVICE), 0);
  await db.close();
}
