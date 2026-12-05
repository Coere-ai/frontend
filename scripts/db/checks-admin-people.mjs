// Checks of migration 20261126300000_admin_people: the Statistics levels and
// storage totals, the Users table's sorts, windows, search and pages, that a
// person who turned usage statistics off shows no feature count anywhere in
// it, that the faster peak times answer exactly as the first one did, and
// that nobody but the server may call any of them. Runs on a database of its
// own, so the rows the other checks seed stay apart.

import { as, check, equal, one, refused, rows } from "./harness.mjs";

const ID = (n) => `00000000-0000-4000-8000-0000000000b${n}`;

// Invented people: usernames, a display name, and what each did.
const PEOPLE = [
  { n: 1, username: "maya_collins", display: "Maya Collins", joined: 40, seen: 0, chats: 90, tokens: 500, cost: 700, recent: { chats: 2, tokens: 10, cost: 5 } },
  { n: 2, username: "theo_reyes", display: "Theo Reyes", joined: 30, seen: 3, chats: 40, tokens: 9000, cost: 100, recent: { chats: 30, tokens: 4000, cost: 90 } },
  { n: 3, username: "lena_kraus", display: null, joined: 20, seen: null, chats: 10, tokens: 0, cost: 50000, recent: null },
  { n: 4, username: "maya_ortiz", display: "Maya Ortiz", joined: 10, seen: 1, chats: 0, tokens: 20, cost: 0, recent: { chats: 0, tokens: 0, cost: 8 } },
  { n: 5, username: "ma_x", display: null, joined: 5, seen: null, chats: 0, tokens: 0, cost: 0, recent: null },
];

export const ADMIN_PEOPLE_FUNCTIONS = [
  "admin_levels()",
  "admin_people(text, text, text, integer, bigint, timestamp with time zone, uuid)",
  "admin_storage_totals()",
  "admin_activity_peak(date, date, text)",
];

const CALLS = [
  "select * from public.admin_levels()",
  "select * from public.admin_people('chats', 'all', '', 10, null, null, null)",
  "select * from public.admin_storage_totals()",
  "select * from public.admin_activity_peak(null, null, 'UTC')",
];

async function seed(db) {
  for (const p of PEOPLE) {
    await db.query(
      `insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at, created_at) values ($1, $2, $3, now(), now() - $4 * interval '1 day')`,
      [ID(p.n), `${p.username}@users.coere.ai`, JSON.stringify({ username: p.username }), p.joined],
    );
    await db.query(
      `update public.profiles set display_name = $2, created_at = now() - $3 * interval '1 day',
              last_seen_at = case when $4::int is null then null else now() - $4::int * interval '1 day' end where id = $1`,
      [ID(p.n), p.display, p.joined, p.seen],
    );
    await db.query(
      `insert into public.user_totals (user_id, chats_saved, tokens_sent, cost_micros, memories, chats, input_tokens, output_tokens)
         values ($1, $2, $3, $4, 3, 2, 10, 5)
         on conflict (user_id) do update set chats_saved = excluded.chats_saved, tokens_sent = excluded.tokens_sent,
           cost_micros = excluded.cost_micros, memories = excluded.memories, chats = excluded.chats,
           input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens`,
      [ID(p.n), p.chats, p.tokens, p.cost],
    );
    if (p.recent) {
      const today = "(now() at time zone 'utc')::date";
      await db.query(`insert into public.activity_daily_user (user_id, day, kind, ai, uses, tokens_sent) values ($1, ${today} - 2, 'extract_chat', 'claude', $2, 0), ($1, ${today} - 3, 'context_import', 'chatgpt', 1, $3)`, [ID(p.n), p.recent.chats, p.recent.tokens]);
      // Days outside the window never count in it.
      await db.query(`insert into public.activity_daily_user (user_id, day, kind, ai, uses, tokens_sent) values ($1, ${today} - 40, 'extract_chat', 'claude', 500, 0)`, [ID(p.n)]);
      await db.query(`insert into public.usage_daily (user_id, day, requests, input_tokens, output_tokens, cost_micros) values ($1, ${today} - 1, 1, 7, 3, $2), ($1, ${today} - 45, 1, 1, 1, 99999)`, [ID(p.n), p.recent.cost]);
    }
  }
  await db.query(`update public.profiles set status = 'suspended' where id = $1`, [ID(5)]);
  // Two backups and an organization's graph in the memory bucket.
  await db.query(`insert into storage.objects (bucket_id, name, metadata) values
    ('memory', $1 || '/memory.coere', '{"size": 1000}'), ('memory', $1 || '/index.json', '{"size": 200}'),
    ('memory', $2 || '/memory.coere', '{"size": 3000}'), ('memory', 'org/x/graph.json', '{"size": 40}')`, [ID(1), ID(2)]);
}

// A year and a month of product hours, every kind and AI at uneven counts,
// the accounts seen and the metered calls, for the peak times.
async function seedHours(db) {
  await db.exec(`
    insert into public.activity_hourly (hour, kind, ai, uses, tokens_saved, tokens_sent)
    select h, k, a, (extract(epoch from h)::bigint / 3600 * 7 + length(k) * 3 + length(a)) % 23, 0,
           case when k in ('context_import', 'transfer') then (extract(epoch from h)::bigint / 3600) % 977 else 0 end
      from generate_series(date_trunc('hour', now()) - interval '400 days', date_trunc('hour', now()), interval '1 hour') h,
           unnest(array['extract_chat', 'context_import', 'transfer', 'memory_search']) k,
           unnest(array['chatgpt', 'claude', '']) a
     where (extract(epoch from h)::bigint / 3600) % 5 <> 0;
    insert into public.active_counts (grain, at, accounts)
    select 'hour', h, (extract(epoch from h)::bigint / 3600) % 41
      from generate_series(date_trunc('hour', now()) - interval '400 days', date_trunc('hour', now()), interval '1 hour') h
     where (extract(epoch from h)::bigint / 3600) % 3 <> 0
    on conflict do nothing;
    insert into public.ai_hourly (hour, model, requests, input_tokens, output_tokens, cost_micros)
    select h, m, (extract(epoch from h)::bigint / 3600) % 13, (extract(epoch from h)::bigint / 3600) % 1009, 5, 9
      from generate_series(date_trunc('hour', now()) - interval '400 days', date_trunc('hour', now()), interval '1 hour') h,
           unnest(array['claude-haiku-5-5', 'claude-sonnet-5-5']) m
     where (extract(epoch from h)::bigint / 3600) % 7 <> 0
    on conflict do nothing;
  `);
}

// The peak times as 20261126100000_activity first wrote them, kept under
// another name, so the faster one can be held to the same answer.
async function oldPeak(db, sql) {
  const src = sql.find((s) => /create or replace function public\.admin_activity_peak/.test(s) && /20261125000000_proxy_settle/.test(s));
  const body = src?.match(/create or replace function public\.admin_activity_peak[\s\S]*?\n\$\$;\n/)?.[0];
  check("the first peak times are found to compare with", !!body);
  if (body) await db.exec(body.replace("public.admin_activity_peak", "public.first_activity_peak"));
}

async function checkPeak(db) {
  for (const [from, to, tz] of [
    ["current_date - 29", "current_date", "UTC"],
    ["current_date - 364", "current_date", "UTC"],
    ["current_date - 364", "current_date", "Europe/Berlin"],
    ["current_date - 364", "current_date", "America/New_York"],
    ["current_date - 89", "current_date", "Asia/Kolkata"],
    ["current_date - 6", "current_date", "Pacific/Chatham"],
    ["null", "null", "UTC"],
  ]) {
    const q = (f) => `select json_agg(t order by t.dow, t.hour)::text as j from public.${f}(${from}, ${to}, '${tz}') t`;
    const now = await one(db, `peak ${tz}`, q("admin_activity_peak"));
    const was = await one(db, `first peak ${tz}`, q("first_activity_peak"));
    check(`the faster peak times answer as the first did, ${from} to ${to} in ${tz}`, !!now && now === was, `${now?.slice(0, 200)} against ${was?.slice(0, 200)}`);
  }
  const cells = await one(db, "a year has every cell", "select count(*)::int from public.admin_activity_peak(current_date - 364, current_date, 'Europe/Berlin')");
  equal("a year in a named zone has all 168 cells", cells, 168);
}

async function checkStorage(db) {
  await as(db, "service_role", null, async () => {
    const got = await rows(db, "storage totals", "select bucket_id, objects::int, bytes::int from public.admin_storage_totals()");
    // The empty resume bucket of 20261211000000_admin_round, and the empty chats bucket of 20261213000000_thin_v4, are buckets of their own.
    equal("storage totals are one row a bucket, not a row a folder", got, [
      { bucket_id: "chats", objects: 0, bytes: 0 },
      { bucket_id: "memory", objects: 4, bytes: 4240 },
      { bucket_id: "resumes", objects: 0, bytes: 0 },
    ]);
    const folders = await one(db, "folders", "select count(*)::int from public.admin_storage_usage()");
    check("the per folder reader still lists every folder for the Database page", folders === 6, String(folders));
  });
}

// Theo shared for months, then turned usage statistics off without deleting
// what was kept. His rows stay in the database; the Users table must show
// none of his feature counts, rank him by none, and page past him by none.
async function checkNotShared(db) {
  await db.query(`update public.profiles set share_usage = false, share_usage_at = now() where id = $1`, [ID(2)]);
  await as(db, "service_role", null, async () => {
    equal("all time by chats saved leaves out a person who stopped sharing", await walk(db, "chats", "all", ""), ["maya_collins", "lena_kraus", "ma_x", "maya_ortiz"]);
    equal("all time by tokens moved leaves them out", await walk(db, "tokens", "all", ""), ["maya_collins", "maya_ortiz", "ma_x", "lena_kraus"]);
    equal("30 days by chats saved leaves them out", await walk(db, "chats", "30d", ""), ["maya_collins"]);
    equal("30 days by tokens moved leaves them out", await walk(db, "tokens", "30d", ""), ["maya_collins"]);
    equal("a search by chats saved leaves them out", await walk(db, "chats", "all", "theo"), []);
    equal("a search by tokens over 30 days leaves them out", await walk(db, "tokens", "30d", "theo"), []);
    equal("by spend they keep their place: spend is billing", await walk(db, "spend", "all", ""), ["lena_kraus", "maya_collins", "theo_reyes", "ma_x", "maya_ortiz"]);
    equal("by joined they are listed", await walk(db, "joined", "all", ""), ["ma_x", "maya_ortiz", "lena_kraus", "theo_reyes", "maya_collins"]);
    for (const [sort, window] of [["joined", "all"], ["last_active", "all"], ["spend", "all"], ["spend", "30d"], ["joined", "30d"]]) {
      const theo = (await page(db, sort, window, "theo", 5, null))?.[0];
      equal(`by ${sort} over ${window} their feature counts read 0 and their spend stays`, [theo?.share_usage, theo?.chats_saved, theo?.memory_sent, theo?.tokens_sent].map(String), ["false", "0", "0", "0"]);
      check(`by ${sort} over ${window} their spend is still shown`, Number(theo?.cost_micros) > 0, JSON.stringify(theo));
    }
    const kept = await one(db, "kept", "select chats_saved::int from public.user_totals where user_id = $1", [ID(2)]);
    equal("their counts from before are still stored until they delete them", kept, 40);
  });
  await db.query(`update public.profiles set share_usage = true, share_usage_at = now() where id = $1`, [ID(2)]);
}

const names = (r) => r?.map((x) => x.username);

async function page(db, sort, window, query, limit, after) {
  return rows(db, `people ${sort} ${window} ${query}`, "select * from public.admin_people($1, $2, $3, $4, $5, $6, $7)", [
    sort,
    window,
    query,
    limit,
    after?.num ?? null,
    after?.at ?? null,
    after?.id ?? null,
  ]);
}

// Every page of a sort, walked as the panel walks it.
async function walk(db, sort, window, query) {
  const out = [];
  let after = null;
  for (let i = 0; i < 10; i += 1) {
    const got = await page(db, sort, window, query, 2, after);
    if (!got || got.length === 0) break;
    out.push(...got);
    const last = got.at(-1);
    after = {
      id: last.user_id,
      num: sort === "chats" ? last.chats_saved : sort === "tokens" ? last.tokens_sent : sort === "spend" ? last.cost_micros : null,
      at: sort === "joined" ? last.created_at : sort === "last_active" ? last.last_seen_at : null,
    };
    if (got.length < 2) break;
  }
  return names(out);
}

async function checkPeople(db) {
  await as(db, "service_role", null, async () => {
    const levels = (await rows(db, "levels", "select * from public.admin_levels()"))?.[0];
    equal("the levels are added up in the database", Object.fromEntries(Object.entries(levels ?? {}).map(([k, v]) => [k, Number(v)])), {
      accounts: 5,
      organizations: 0,
      suspended: 1,
      live_devices: 0,
      memories: 15,
      chats: 10,
    });

    equal("all time by chats saved, every page, ties by id", await walk(db, "chats", "all", ""), ["maya_collins", "theo_reyes", "lena_kraus", "ma_x", "maya_ortiz"]);
    equal("all time by spend", await walk(db, "spend", "all", ""), ["lena_kraus", "maya_collins", "theo_reyes", "ma_x", "maya_ortiz"]);
    equal("joined, newest first, every page", await walk(db, "joined", "all", ""), ["ma_x", "maya_ortiz", "lena_kraus", "theo_reyes", "maya_collins"]);
    equal("last active, the never seen last", await walk(db, "last_active", "all", ""), ["maya_collins", "maya_ortiz", "theo_reyes", "ma_x", "lena_kraus"]);

    equal("30 days by chats saved lists only those with some", await walk(db, "chats", "30d", ""), ["theo_reyes", "maya_collins"]);
    equal("30 days by tokens moved", await walk(db, "tokens", "30d", ""), ["theo_reyes", "maya_collins"]);
    equal("30 days by spend", await walk(db, "spend", "30d", ""), ["theo_reyes", "maya_ortiz", "maya_collins"]);
    const theo = (await page(db, "chats", "30d", "", 1, null))?.[0];
    equal("30 day numbers leave out older days", [theo?.chats_saved, theo?.memory_sent, theo?.tokens_sent, theo?.ai_tokens, theo?.cost_micros].map(Number), [30, 1, 4000, 10, 90]);
    const all = (await page(db, "joined", "all", "maya_collins", 1, null))?.[0];
    equal("all time numbers are the running totals", [all?.chats_saved, all?.tokens_sent, all?.ai_tokens, all?.cost_micros].map(Number), [90, 500, 15, 700]);
    equal("a row names the person, never an email", Object.keys(all ?? {}).filter((k) => /mail/.test(k)), []);
    equal("the display name comes along", all?.display_name, "Maya Collins");

    equal("search keeps usernames that start with it, any case", await walk(db, "chats", "all", "MAYA"), ["maya_collins", "maya_ortiz"]);
    equal("search by last active pages past the never seen", await walk(db, "last_active", "all", "ma"), ["maya_collins", "maya_ortiz", "ma_x"]);
    equal("search by joined", await walk(db, "joined", "all", "ma"), ["ma_x", "maya_ortiz", "maya_collins"]);
    equal("search over 30 days", await walk(db, "spend", "30d", "maya"), ["maya_ortiz", "maya_collins"]);
    equal("an underscore in a search is a plain character", await walk(db, "joined", "all", "ma_"), ["ma_x"]);
    equal("a percent sign matches nothing", await walk(db, "joined", "all", "%"), []);
    await refused(db, "an unknown sort is refused", "select * from public.admin_people('email', 'all', '', 10, null, null, null)", /unknown sort/);
    await refused(db, "an unknown window is refused", "select * from public.admin_people('chats', '7d', '', 10, null, null, null)", /unknown window/);
    equal("a page is at most 200", (await page(db, "joined", "all", "", 100000, null))?.length, 5);
  });
}

async function checkGrants(db) {
  for (const role of ["anon", "authenticated"]) {
    const open = await rows(db, `${role} functions`, `select f from unnest($1::text[]) f where has_function_privilege($2, 'public.' || f, 'execute')`, [ADMIN_PEOPLE_FUNCTIONS, role]);
    equal(`${role} may execute none of these admin functions`, open?.map((r) => r.f), []);
    await as(db, role, role === "authenticated" ? ID(1) : null, async () => {
      for (const sql of CALLS) await refused(db, `${role} is refused ${sql.slice(0, 50)}`, sql, /permission denied/);
    });
  }
  const invoker = await rows(db, "invoker", "select proname from pg_proc where proname in ('admin_levels', 'admin_people', 'admin_storage_totals', 'admin_activity_peak') and prosecdef");
  check("all run as their caller", invoker?.length === 0, JSON.stringify(invoker));
}

export async function checkAdminPeople(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const s of sql) await db.exec(s);
  await seed(db);
  await checkPeople(db);
  await checkNotShared(db);
  await checkStorage(db);
  await seedHours(db);
  await oldPeak(db, sql);
  await checkPeak(db);
  await checkGrants(db);
  await db.close();
}
