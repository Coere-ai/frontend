// Checks of migration 17's chat writes (section T12, coere-v2
// apps/cloud/src/chats): the batch read, the write with its tombstone,
// compare and swap and plan limit, the search pieces, the library delete
// with its tombstones, and the Library's search and totals. Runs on a database of its own, after every
// migration, with two fake accounts whose rows must stay apart.

import { as, equal, one, refused, rows } from "./harness.mjs";

const A = "00000000-0000-4000-8000-0000000017c1";
const B = "00000000-0000-4000-8000-0000000017d2";
const KEY = "chatgpt:fake-chat-1";
const SHA = (c) => c.repeat(64);

async function person(db, id, username) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values ($1, $2, $3, now()) on conflict do nothing`, [id, `${username}@users.coere.ai`, JSON.stringify({ username })]);
}

const row = (user, over = {}) => ({
  chat_key: KEY,
  platform: "chatgpt",
  site_id: "fake-chat-1",
  title: "Fake chat",
  archived: false,
  adapter: "fake-data@1.0.0",
  captured_at: "2026-12-05T11:00:00Z",
  message_count: 2,
  tail_hash: "a".repeat(32),
  body_sha: SHA("1"),
  text_sha: SHA("2"),
  text_bytes: 400,
  body_path: `${user}/x/1.json.gz`,
  body_bytes: 100,
  parse_state: "parsed",
  ...over,
});

// jsonb keeps its keys in its own order, so answers are compared with their keys sorted.
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const same = (name, actual, expected) => equal(name, sorted(actual), sorted(expected));

const CHUNKS = [{ seq: 0, msg_start: 1, msg_end: 2, text: "fake tomatoes by the fence" }];

async function put(db, user, r, chunks, expect, manual = false) {
  return one(db, "put", "select public.cloud_chat_put($1, $2::jsonb, $3::jsonb, $4, $5)", [user, JSON.stringify(r), chunks === null ? null : JSON.stringify(chunks), expect, manual]);
}

async function checkWrites(db) {
  same("a new chat is taken at seq 1", await put(db, A, row(A), CHUNKS, null), { outcome: "new", seq: 1 });
  equal("its text size is kept", Number(await one(db, "text bytes", "select text_bytes from public.chats where user_id = $1", [A])), 400);
  equal("its key hash is made by the database", await one(db, "sha", "select key_sha = encode(sha256(convert_to(chat_key, 'UTF8')), 'hex') from public.chats where user_id = $1", [A]), true);
  equal("its pieces search by text", await one(db, "tsv", "select count(*)::int from public.chat_chunks where user_id = $1 and tsv @@ to_tsquery('simple', 'tomatoes')", [A]), 1);
  equal("the library counts it", (await rows(db, "lib", "select seq::int, chats, bytes::int from public.chat_libraries where user_id = $1", [A]))?.[0], { seq: 1, chats: 1, bytes: 100 });
  same("a write from a stale read is a conflict", await put(db, A, row(A, { body_sha: SHA("3") }), null, null), { outcome: "conflict" });
  same("a write from the stored hash updates", await put(db, A, row(A, { body_sha: SHA("3"), title: "Fake, renamed", body_bytes: 150 }), null, SHA("1")), { outcome: "updated", seq: 2 });
  equal("null pieces keep the pieces", await one(db, "kept", "select count(*)::int from public.chat_chunks where user_id = $1", [A]), 1);
  equal("the library counts the growth only", (await rows(db, "lib2", "select chats, bytes::int from public.chat_libraries where user_id = $1", [A]))?.[0], { chats: 1, bytes: 150 });
  const heads = await one(db, "heads", "select public.cloud_chat_heads($1, array[$2, 'claude:none'])", [A, KEY]);
  equal("the batch read finds the row", heads?.rows?.map((r) => [r.chat_key, r.title, r.text_sha]), [[KEY, "Fake, renamed", SHA("2")]]);
  same("the batch read of B finds nothing of A", await one(db, "heads b", "select public.cloud_chat_heads($1, array[$2])", [B, KEY]), { rows: [], tombstoned: [] });
}

async function checkLimit(db) {
  await db.query("update public.plans set chat_storage_limit_bytes = 200 where id = 'free'");
  same("a chat that would pass the plan limit is refused", await put(db, B, row(B, { body_bytes: 201 }), CHUNKS, null), { outcome: "storage_full" });
  equal("so B holds nothing", await one(db, "b none", "select count(*)::int from public.chats where user_id = $1", [B]), 0);
  same("a growth past the limit is refused", await put(db, A, row(A, { body_sha: SHA("4"), body_bytes: 250 }), null, SHA("3")), { outcome: "storage_full" });
  await db.query("update public.plans set chat_storage_limit_bytes = 100 where id = 'free'");
  same("a chat that shrinks is taken even over the limit", await put(db, A, row(A, { body_sha: SHA("5"), body_bytes: 120 }), null, SHA("3")), { outcome: "updated", seq: 3 });
  await db.query("update public.plans set chat_storage_limit_bytes = 1073741824 where id = 'free'");
}

async function checkDelete(db) {
  same("B saves the same key apart", await put(db, B, row(B), CHUNKS, null), { outcome: "new", seq: 1 });
  const out = await one(db, "remove", "select public.cloud_chats_remove($1, array[$2, 'claude:never-held', 'not a key'])", [A, KEY]);
  same("delete answers the objects and a new seq", out, { removed: [{ key: KEY, body_path: `${A}/x/1.json.gz`, raw_path: null }], seq: 4 });
  equal("the pieces went with the row", await one(db, "pieces", "select count(*)::int from public.chat_chunks where user_id = $1", [A]), 0);
  equal("every chat key asked has a tombstone", await one(db, "tombs", "select count(*)::int from public.chat_tombstones where user_id = $1 and seq = 4", [A]), 2);
  equal("the library is empty again", (await rows(db, "lib3", "select chats, bytes::int from public.chat_libraries where user_id = $1", [A]))?.[0], { chats: 0, bytes: 0 });
  equal("B keeps its chat", await one(db, "b kept", "select count(*)::int from public.chats where user_id = $1", [B]), 1);
  equal("the batch read names the tombstone", (await one(db, "heads t", "select public.cloud_chat_heads($1, array[$2])", [A, KEY]))?.tombstoned, [KEY]);
  same("a capture of a deleted chat is refused", await put(db, A, row(A), CHUNKS, null), { outcome: "deleted" });
  same("a save by hand is taken", await put(db, A, row(A), CHUNKS, null, true), { outcome: "new", seq: 5 });
  equal("and lifts the tombstone", await one(db, "lifted", "select count(*)::int from public.chat_tombstones where user_id = $1 and key_sha = encode(sha256(convert_to($2, 'UTF8')), 'hex')", [A, KEY]), 0);
}

async function checkSearch(db) {
  await put(db, A, row(A, { chat_key: "claude:fake-chat-2", platform: "claude", site_id: "fake-chat-2", title: "Fake garden plan", body_sha: SHA("6"), body_path: `${A}/y/2.json.gz`, body_bytes: 10 }), [
    { seq: 0, msg_start: 1, msg_end: 1, text: "fake tomatoes and fake basil" },
    { seq: 1, msg_start: 2, msg_end: 2, text: "fake tomatoes again, tomatoes twice" },
  ], null);
  const found = await one(db, "search", "select public.cloud_chat_search($1, 'tomatoes', 8, null, null, null, null)", [A]);
  equal("search finds the best piece of each chat", found?.hits?.map((h) => [h.chat_key, h.msg_start]).sort(), [["chatgpt:fake-chat-1", 1], ["claude:fake-chat-2", 2]]);
  equal("and counts every piece that matched", found?.total, 3);
  equal("search filters by AI", (await one(db, "by ai", "select public.cloud_chat_search($1, 'tomatoes', 8, array['claude'], null, null, null)", [A]))?.hits?.length, 1);
  equal("search filters by date", (await one(db, "by date", "select public.cloud_chat_search($1, 'tomatoes', 8, null, null, '2030-01-01', '2031-01-01')", [A]))?.total, 0);
  equal("search finds a chat by its title alone, by its first piece", (await one(db, "by title", "select public.cloud_chat_search($1, 'garden', 8, null, null, null, null)", [A]))?.hits?.map((h) => [h.chat_key, h.msg_start]), [["claude:fake-chat-2", 1]]);
  equal("search of B finds nothing of A", await one(db, "b search", "select public.cloud_chat_search($1, 'basil', 8, null, null, null, null)", [B]), { hits: [], total: 0 });
  const stats = await one(db, "stats", "select public.cloud_chat_stats($1)", [A]);
  equal("the totals count chats, pieces and each AI", [stats?.conversations, stats?.chunks, stats?.by_platform?.claude], [2, 3, { bytes: 10, conversations: 1 }]);
}

async function checkLocked(db) {
  for (const fn of ["cloud_chat_heads(uuid, text[])", "cloud_chat_put(uuid, jsonb, jsonb, text, boolean)", "cloud_chats_remove(uuid, text[])", "cloud_chat_search(uuid, text, integer, text[], text[], timestamptz, timestamptz)", "cloud_chat_stats(uuid)"]) {
    equal(`${fn} is not for a person`, await one(db, `fn ${fn}`, "select has_function_privilege('authenticated', $1, 'execute')", [`public.${fn}`]), false);
    equal(`${fn} is not for anon`, await one(db, `anon ${fn}`, "select has_function_privilege('anon', $1, 'execute')", [`public.${fn}`]), false);
    equal(`${fn} is for the server`, await one(db, `srv ${fn}`, "select has_function_privilege('service_role', $1, 'execute')", [`public.${fn}`]), true);
  }
  await as(db, "authenticated", A, async () => {
    await refused(db, "a person cannot write a chat", "select public.cloud_chat_put($1, '{}'::jsonb, null, null, true)", /permission denied/, [A]);
    equal("a person reads their own text hash", await one(db, "own", "select count(*)::int from public.chats where text_sha is not null"), 2);
  });
}

export async function checkThinChats(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  await person(db, A, "fake_chats_a");
  await person(db, B, "fake_chats_b");
  await checkWrites(db);
  await checkLimit(db);
  await checkDelete(db);
  await checkSearch(db);
  await checkLocked(db);
  await db.exec(sql.at(-1));
  equal("a rerun keeps the chats and their text hash", await one(db, "rerun", "select count(*)::int from public.chats where text_sha is not null"), 3);
  await db.close();
}
