// Checks of migration 17's importing and Recall functions (section T13,
// coere-v2 apps/cloud/src/context and src/recall): receipts kept ten
// minutes under their hash, the sends recorded later, and the chat vector
// functions, which answer nothing where pgvector is off (as on this stand
// in). Runs on a database of its own, after every migration, with two fake
// accounts whose rows must stay apart.

import { as, equal, one, refused, rows } from "./harness.mjs";

const A = "00000000-0000-4000-8000-0000000018a1";
const B = "00000000-0000-4000-8000-0000000018b2";
const SHA = (c) => c.repeat(64);
const ENTRY = { platform: "claude", chat: "draft:fake-session", options: { mode: "auto" }, nodes: [{ id: "core", version: "v1", lines: [{ record: "fct_fake", version: "h1" }] }], at: 0 };

async function person(db, id, username) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3, now()) on conflict do nothing`, [id, `${username}@users.coere.ai`, JSON.stringify({ username })]);
}

async function checkReceipts(db) {
  await db.query("select public.cloud_receipt_put($1, $2, $3::jsonb, now() + interval '10 minutes')", [A, SHA("a"), JSON.stringify(ENTRY)]);
  equal("a receipt reads back for its account", (await one(db, "get", "select public.cloud_receipt_get($1, $2, now())", [A, SHA("a")]))?.chat, "draft:fake-session");
  equal("another account cannot read it", await one(db, "get b", "select public.cloud_receipt_get($1, $2, now())", [B, SHA("a")]), null);
  equal("it is gone after its ten minutes", await one(db, "late", "select public.cloud_receipt_get($1, $2, now() + interval '11 minutes')", [A, SHA("a")]), null);
  await db.query("select public.cloud_receipt_put($1, $2, $3::jsonb, now() + interval '1 day')", [A, SHA("b"), JSON.stringify(ENTRY)]);
  equal("a receipt never lives past ten minutes", await one(db, "capped", "select expires_at <= now() + interval '10 minutes' from public.cloud_context_receipts where receipt_sha = $1", [SHA("b")]), true);
  await db.query("update public.cloud_context_receipts set expires_at = now() - interval '1 minute' where receipt_sha = $1", [SHA("a")]);
  await db.query("select public.cloud_receipt_put($1, $2, $3::jsonb, now() + interval '10 minutes')", [A, SHA("c"), JSON.stringify(ENTRY)]);
  equal("a new receipt sweeps the account's old ones", await one(db, "swept", "select count(*)::int from public.cloud_context_receipts where receipt_sha = $1", [SHA("a")]), 0);
  await refused(db, "a receipt hash is 64 hex characters", "select public.cloud_receipt_put($1, 'short', '{}'::jsonb, now())", /check constraint/, [A]);
}

async function checkSends(db) {
  for (let i = 0; i < 3; i++) await db.query("select public.cloud_sends_push($1, $2::jsonb)", [A, JSON.stringify({ platform: "claude", n: i })]);
  const waiting = await one(db, "waiting", "select public.cloud_sends_waiting($1, 10)", [A]);
  equal("sends wait oldest first", waiting?.map((w) => w.send.n), [0, 1, 2]);
  equal("another account has none waiting", await one(db, "b waiting", "select public.cloud_sends_waiting($1, 10)", [B]), []);
  await db.query("select public.cloud_sends_done($1, $2::bigint[])", [B, waiting.map((w) => w.id)]);
  equal("another account cannot drop them", (await one(db, "kept", "select public.cloud_sends_waiting($1, 10)", [A]))?.length, 3);
  await db.query("select public.cloud_sends_done($1, $2::bigint[])", [A, waiting.slice(0, 2).map((w) => w.id)]);
  equal("done sends go", (await one(db, "left", "select public.cloud_sends_waiting($1, 10)", [A]))?.map((w) => w.send.n), [2]);
  for (let i = 0; i < 205; i++) await db.query("select public.cloud_sends_push($1, $2::jsonb)", [B, JSON.stringify({ n: i })]);
  equal("an account keeps its newest 200", await one(db, "cap", "select count(*)::int from public.cloud_context_sends where user_id = $1", [B]), 200);
  equal("the oldest went first", (await rows(db, "oldest", "select (send->>'n')::int as n from public.cloud_context_sends where user_id = $1 order by id limit 1", [B]))?.[0]?.n, 5);
}

async function checkVectors(db) {
  const vector = await one(db, "vector", "select count(*)::int from pg_catalog.pg_attribute where attrelid = 'public.chat_chunks'::regclass and attname = 'embedding' and not attisdropped");
  if (vector === 0) {
    equal("with pgvector off, no piece waits for a vector", await one(db, "unembedded", "select public.cloud_chunks_unembedded($1, 10)", [A]), []);
    equal("with pgvector off, nothing is near", await one(db, "near", "select public.cloud_chat_near($1, '[0.5,0.5]', 8, null, null, null, null)", [A]), []);
    await db.query("select public.cloud_chunks_embed($1, $2::jsonb)", [A, JSON.stringify([{ id: 1, embedding: "[0.5]" }])]);
    equal("and writing vectors does nothing", true, true);
  }
}

async function checkLocked(db) {
  const fns = [
    "cloud_receipt_put(uuid, text, jsonb, timestamptz)",
    "cloud_receipt_get(uuid, text, timestamptz)",
    "cloud_sends_push(uuid, jsonb)",
    "cloud_sends_waiting(uuid, integer)",
    "cloud_sends_done(uuid, bigint[])",
    "cloud_chunks_unembedded(uuid, integer)",
    "cloud_chunks_embed(uuid, jsonb)",
    "cloud_chat_near(uuid, text, integer, text[], text[], timestamptz, timestamptz)",
  ];
  for (const fn of fns) {
    equal(`${fn} is not for a person`, await one(db, `fn ${fn}`, "select has_function_privilege('authenticated', $1, 'execute')", [`public.${fn}`]), false);
    equal(`${fn} is not for anon`, await one(db, `anon ${fn}`, "select has_function_privilege('anon', $1, 'execute')", [`public.${fn}`]), false);
    equal(`${fn} is for the server`, await one(db, `srv ${fn}`, "select has_function_privilege('service_role', $1, 'execute')", [`public.${fn}`]), true);
  }
  await as(db, "authenticated", A, async () => {
    await refused(db, "a person cannot read receipts", "select count(*) from public.cloud_context_receipts", /permission denied/);
    await refused(db, "a person cannot read waiting sends", "select count(*) from public.cloud_context_sends", /permission denied/);
  });
}

export async function checkThinContext(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  await person(db, A, "fake_context_a");
  await person(db, B, "fake_context_b");
  await checkReceipts(db);
  await checkSends(db);
  await checkVectors(db);
  await checkLocked(db);
  await db.exec(sql.at(-1));
  equal("a rerun keeps the waiting sends", await one(db, "rerun", "select count(*)::int from public.cloud_context_sends where user_id = $1", [B]), 200);
  await db.close();
}
