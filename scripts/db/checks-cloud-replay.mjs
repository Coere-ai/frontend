// Checks of migration 20261213000000_thin_v4's section T11 (coere-v2
// docs/design/v4-thin.md 7.2, 8.5): the keyed calls of the cloud's builds,
// which carry the service credential and no device, kept per account. A key
// is claimed with a running row, a second look waits on it, the sealed
// answer comes back for the same body only, a running row of a killed call
// is claimed anew, expired rows go, one account never sees another's key,
// and neither API role can read the table or call its functions. Every
// check that writes is rolled back.

import { A, B } from "./checks-accounts.mjs";
import { as, check, equal, one, refused, rows } from "./harness.mjs";

const asServer = (db, fn) => as(db, "service_role", null, fn);
const key = (n) => `c${String(n).padStart(42, "0")}`;
const BODY = "a".repeat(64);
const OTHER = "b".repeat(64);

export async function checkCloudReplay(db) {
  const begin = (k, body = BODY, user = A) =>
    asServer(db, async () => (await rows(db, `cloud begin ${k}`, "select * from public.cloud_call_replay_begin($1, $2, $3)", [user, k, body]))?.[0]);

  equal("cloud_call_replay has Row Level Security on", await one(db, "rls", "select relrowsecurity from pg_class where oid = 'public.cloud_call_replay'::regclass"), true);

  await db.exec("begin");
  equal("a cloud key is claimed", (await begin(key(1)))?.state, "new");
  equal("the same cloud key again is running", (await begin(key(1)))?.state, "running");
  equal("the same cloud key with another body is a mismatch", (await begin(key(1), OTHER))?.state, "mismatch");
  equal("another account's same key is its own", (await begin(key(1), BODY, B))?.state, "new");
  const sealed = Uint8Array.from([1, 2, 3]);
  equal("the cloud answer is stored", await asServer(db, () => one(db, "done", "select public.cloud_call_replay_done($1, $2, $3::bytea)", [A, key(1), sealed])), true);
  const done = await begin(key(1));
  equal("a stored cloud key answers done", done?.state, "done");
  equal("with its sealed bytes", Buffer.from(done?.sealed ?? []).toString("hex"), "010203");
  equal("a stored cloud row is never stored over", await asServer(db, () => one(db, "again", "select public.cloud_call_replay_done($1, $2, $3::bytea)", [A, key(1), Uint8Array.from([9])])), false);

  equal("a second cloud key is claimed", (await begin(key(2)))?.state, "new");
  await asServer(db, () => rows(db, "drop", "select public.cloud_call_replay_drop($1, $2)", [A, key(2)]));
  equal("a dropped cloud key is claimed anew", (await begin(key(2)))?.state, "new");
  await db.query("update public.cloud_call_replay set created_at = now() - interval '6 minutes' where call_key = $1 and user_id = $2", [key(2), A]);
  equal("a running cloud row of a killed step is claimed anew", (await begin(key(2)))?.state, "new");
  await asServer(db, () => rows(db, "drop done", "select public.cloud_call_replay_drop($1, $2)", [A, key(1)]));
  equal("a drop never takes a stored cloud answer", (await begin(key(1)))?.state, "done");
  await db.query("update public.cloud_call_replay set expires_at = now() - interval '1 second' where call_key = $1 and user_id = $2", [key(1), A]);
  equal("an expired cloud row goes and its key is claimed anew", (await begin(key(1)))?.state, "new");
  await db.exec("rollback");

  for (const role of ["anon", "authenticated"]) {
    await as(db, role, role === "authenticated" ? A : null, async () => {
      await refused(db, `${role} cannot read cloud_call_replay`, "select * from public.cloud_call_replay", /permission denied/);
      await refused(db, `${role} cannot call cloud_call_replay_begin`, "select * from public.cloud_call_replay_begin($1, $2, $3)", /permission denied/, [A, key(1), BODY]);
    });
  }
  check("the cloud replay checks ran", true);
}
