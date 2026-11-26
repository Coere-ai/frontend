// Checks of migration 20261126300000_admin_people: the Statistics levels,
// the Users table's sorts, windows, search and pages, and that nobody but
// the server may call either. Runs on a database of its own, so the rows the
// other checks seed stay apart.

import { as, check, equal, refused, rows } from "./harness.mjs";

const ID = (n) => `00000000-0000-4000-8000-0000000000b${n}`;

// Invented people: usernames, a display name, and what each did.
const PEOPLE = [
  { n: 1, username: "maya_collins", display: "Maya Collins", joined: 40, seen: 0, chats: 90, tokens: 500, cost: 700, recent: { chats: 2, tokens: 10, cost: 5 } },
  { n: 2, username: "theo_reyes", display: "Theo Reyes", joined: 30, seen: 3, chats: 40, tokens: 9000, cost: 100, recent: { chats: 30, tokens: 4000, cost: 90 } },
  { n: 3, username: "lena_kraus", display: null, joined: 20, seen: null, chats: 10, tokens: 0, cost: 50000, recent: null },
  { n: 4, username: "maya_ortiz", display: "Maya Ortiz", joined: 10, seen: 1, chats: 0, tokens: 20, cost: 0, recent: { chats: 0, tokens: 0, cost: 8 } },
  { n: 5, username: "ma_x", display: null, joined: 5, seen: null, chats: 0, tokens: 0, cost: 0, recent: null },
];

export const ADMIN_PEOPLE_FUNCTIONS = ["admin_levels()", "admin_people(text, text, text, integer, bigint, timestamp with time zone, uuid)"];

const CALLS = ["select * from public.admin_levels()", "select * from public.admin_people('chats', 'all', '', 10, null, null, null)"];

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
    equal(`${role} may execute neither admin_people function`, open?.map((r) => r.f), []);
    await as(db, role, role === "authenticated" ? ID(1) : null, async () => {
      for (const sql of CALLS) await refused(db, `${role} is refused ${sql.slice(0, 50)}`, sql, /permission denied/);
    });
  }
  const invoker = await rows(db, "invoker", "select proname from pg_proc where proname in ('admin_levels', 'admin_people') and prosecdef");
  check("both run as their caller", invoker?.length === 0, JSON.stringify(invoker));
}

export async function checkAdminPeople(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const s of sql) await db.exec(s);
  await seed(db);
  await checkPeople(db);
  await checkGrants(db);
  await db.close();
}
