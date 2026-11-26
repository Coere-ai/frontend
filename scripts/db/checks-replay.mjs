// Checks of 20261126000000_call_replay.sql (docs/accounts.md 8.4): a keyed
// call claims its key with a running row, a second look waits on it, the
// sealed answer comes back for the same body only, a running row of a killed
// call is claimed anew, a device keeps at most 256 rows, expired rows go, and
// neither API role can read the table or call its functions. Every check
// that writes is rolled back.

import { A, B } from "./checks-accounts.mjs";
import { as, check, equal, one, refused, rows } from "./harness.mjs";

const asServer = (db, fn) => as(db, "service_role", null, fn);
const key = (n) => `k${String(n).padStart(42, "0")}`;
const BODY = "a".repeat(64);
const OTHER = "b".repeat(64);

export async function checkCallReplay(db) {
  const device = await one(db, "a device of A", "select id::text from public.devices where user_id = $1 and revoked_at is null limit 1", [A]);
  check("A has a device for the replay checks", typeof device === "string");
  if (typeof device !== "string") return;
  const begin = (k, body = BODY, user = A) =>
    asServer(db, async () => (await rows(db, `begin ${k}`, "select * from public.call_replay_begin($1, $2, $3, $4)", [user, device, k, body]))?.[0]);

  await db.exec("begin");
  equal("a new key is claimed", (await begin(key(1)))?.state, "new");
  equal("the same key again is running", (await begin(key(1)))?.state, "running");
  equal("the same key with another body is a mismatch", (await begin(key(1), OTHER))?.state, "mismatch");
  equal("the same key for another account is a mismatch", (await begin(key(1), BODY, B))?.state, "mismatch");
  const sealed = Uint8Array.from([1, 2, 3, 4, 5]);
  equal(
    "the answer is stored",
    await asServer(db, () => one(db, "done", "select public.call_replay_done($1, $2, $3, $4::bytea)", [A, device, key(1), sealed])),
    true,
  );
  const done = await begin(key(1));
  equal("a stored key answers done", done?.state, "done");
  check("with the sealed bytes", Buffer.isBuffer(done?.sealed) || done?.sealed instanceof Uint8Array, typeof done?.sealed);
  equal("and only those", Buffer.from(done?.sealed ?? []).toString("hex"), "0102030405");
  equal("a stored row is never stored over", await asServer(db, () => one(db, "again", "select public.call_replay_done($1, $2, $3, $4::bytea)", [A, device, key(1), Uint8Array.from([9])])), false);

  equal("a second key is claimed", (await begin(key(2)))?.state, "new");
  await asServer(db, () => rows(db, "drop", "select public.call_replay_drop($1, $2, $3)", [A, device, key(2)]));
  equal("a dropped key is claimed anew", (await begin(key(2)))?.state, "new");
  await db.query("update public.call_replay set created_at = now() - interval '6 minutes' where call_key = $1", [key(2)]);
  equal("a running row of a killed call is claimed anew", (await begin(key(2)))?.state, "new");
  await asServer(db, () => rows(db, "drop done", "select public.call_replay_drop($1, $2, $3)", [A, device, key(1)]));
  equal("a drop never takes a stored answer", (await begin(key(1)))?.state, "done");

  await db.query("update public.call_replay set expires_at = now() - interval '1 second' where call_key = $1", [key(1)]);
  equal("an expired row goes and its key is claimed anew", (await begin(key(1)))?.state, "new");

  for (let n = 10; n < 10 + 260; n++) await begin(key(n));
  equal("a device keeps at most 256 rows", await one(db, "count", "select count(*)::int from public.call_replay where device_id = $1", [device]), 256);
  equal("the oldest went first", await one(db, "oldest", "select count(*)::int from public.call_replay where call_key = $1", [key(10)]), 0);

  await db.exec("rollback");

  for (const role of ["anon", "authenticated"]) {
    await as(db, role, role === "authenticated" ? A : null, async () => {
      await refused(db, `${role} cannot read call_replay`, "select * from public.call_replay", /permission denied/);
      await refused(db, `${role} cannot call call_replay_begin`, "select * from public.call_replay_begin($1, $2, $3, $4)", /permission denied/, [A, device, key(1), BODY]);
    });
  }
}
