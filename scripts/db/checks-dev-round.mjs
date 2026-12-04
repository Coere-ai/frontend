// Checks of migration 20261212000000_dev_round, section V (docs/admin.md,
// Users): profiles.developer is off for every account, new and old, a
// person can neither read nor change it with their own session, the server
// sets it, and the security kind the admin's change writes is listed. Runs
// on a database of its own, after every migration.

import { as, equal, one, refused } from "./harness.mjs";

const OLD = "00000000-0000-4000-8000-0000000000d1";
const NEW = "00000000-0000-4000-8000-0000000000d2";

// An invented person, as in the other checks.
async function person(db, id, username) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3, now()) on conflict do nothing`, [
    id,
    `${username}@users.coere.ai`,
    JSON.stringify({ username }),
  ]);
}

export async function checkDevRound(bootDatabase, sql) {
  const db = await bootDatabase();
  // An account made before this file runs keeps its row and reads as not a developer.
  for (const file of sql.slice(0, -1)) await db.exec(file);
  await person(db, OLD, "maya_collins");
  await db.exec(sql.at(-1));
  await person(db, NEW, "fernhill_ops");

  equal("the column is a boolean, not null, false by default", await one(db, "column", "select data_type || ' ' || is_nullable || ' ' || column_default from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'developer'"), "boolean NO false");
  equal("no account is a developer to begin with", await one(db, "none", "select count(*)::int from public.profiles where developer"), 0);
  equal("the account from before reads false", await one(db, "old", "select developer from public.profiles where id = $1", [OLD]), false);

  await as(db, "authenticated", NEW, async () => {
    await refused(db, "a person cannot make themselves a developer", "update public.profiles set developer = true where id = $1", /permission denied/, [NEW]);
    await refused(db, "a person cannot read the flag with their own session", "select developer from public.profiles where id = $1", /permission denied/, [NEW]);
    equal("they still read their own profile", await one(db, "own", "select username from public.profiles where id = $1", [NEW]), "fernhill_ops");
  });
  equal("so the flag stayed off", await one(db, "still off", "select developer from public.profiles where id = $1", [NEW]), false);

  await as(db, "service_role", null, () => db.query("update public.profiles set developer = true where id = $1", [NEW]));
  equal("the server sets it", await one(db, "on", "select developer from public.profiles where id = $1", [NEW]), true);

  equal("the admin's change has its security kind", await one(db, "kind", "select suspicious from public.security_event_kinds where kind = 'admin_set_developer'"), false);

  // A second run keeps the flag the server set.
  await db.exec(sql.at(-1));
  equal("a rerun keeps a developer a developer", await one(db, "kept", "select developer from public.profiles where id = $1", [NEW]), true);
  await db.close();
}
