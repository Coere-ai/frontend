// Checks of migration 20261211000000_admin_round, section R (docs/admin.md,
// Requests): the contact, access and hiring tables with their checks and
// no policy, the private resume bucket, an access request added once per
// address, the tabs' counts, the upkeep's 12 month promises and its list of
// resume files no row points to, the new email kinds, that only the server
// may run the functions, and that a rerun over real rows keeps them. Runs on
// a database of its own, after every migration.

import { checkSameFingerprint, schemaFingerprint } from "./checks-limits.mjs";
import { as, check, equal, one, refused, rows } from "./harness.mjs";

const asServer = (db, fn) => as(db, "service_role", null, fn);
const srvOne = (db, name, sql, params = []) => asServer(db, () => one(db, name, sql, params));

export const REQUEST_TABLES = ["contact_requests", "access_requests", "job_applications", "requests_upkeep_state"];
const FUNCTIONS = ["access_request_add(text, text, text, text, text)", "admin_request_counts()", "requests_upkeep_run()", "requests_upkeep()"];
const U1 = "00000000-0000-4000-8000-0000000000d1";
const PATH = (n) => `${String(n).padStart(32, "a")}.pdf`;

async function boot(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  return db;
}

const inTx = async (db, fn) => {
  await db.exec("begin");
  try {
    await fn();
  } finally {
    await db.exec("rollback");
  }
};

async function checkShape(db) {
  for (const table of REQUEST_TABLES) {
    const t = (await db.query(
      `select c.relrowsecurity as rls, (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
         from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = $1`, [table])).rows[0];
    check(`${table} has Row Level Security on and no policy`, t?.rls === true && t?.policies === 0, JSON.stringify(t));
    for (const role of ["anon", "authenticated"]) {
      await as(db, role, role === "authenticated" ? U1 : null, async () => {
        try {
          await db.query(`select count(*) from public.${table}`);
          check(`${role} reads none of ${table}`, false, "was allowed");
        } catch (error) {
          check(`${role} reads none of ${table}`, /permission denied/.test(error.message), error.message);
        }
      });
    }
  }
  for (const fn of FUNCTIONS) {
    const p = (await db.query(
      `select has_function_privilege('anon', $1, 'execute') as anon, has_function_privilege('authenticated', $1, 'execute') as authed,
              has_function_privilege('service_role', $1, 'execute') as server`, [`public.${fn}`])).rows[0];
    check(`${fn} is the server's alone`, !p.anon && !p.authed && p.server, JSON.stringify(p));
  }

  const bucket = (await db.query("select public, file_size_limit::bigint as size, allowed_mime_types as types from storage.buckets where id = 'resumes'")).rows[0];
  equal("the resume bucket is private, 4 MB, PDF, DOC and DOCX", [bucket?.public, Number(bucket?.size), bucket?.types], [
    false, 4194304, ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ]);
  equal("no storage policy names the resume bucket", await one(db, "resume policies", "select count(*)::int from pg_policies where schemaname = 'storage' and (qual like '%resumes%' or with_check like '%resumes%')"), 0);
  await as(db, "authenticated", U1, async () => {
    await refused(db, "a signed in person cannot upload a resume", "insert into storage.objects (bucket_id, name) values ('resumes', 'x.pdf')", /row-level security/);
  });

  // The checks on what is stored.
  const bad = [
    ["an unknown topic is refused", "insert into public.contact_requests (name, email, topic, message) values ('Maya', 'maya@fernhill.example', 'jobs', 'Hi')", /contact_requests_topic_known/],
    ["an uppercase address is refused", "insert into public.contact_requests (name, email, message) values ('Maya', 'Maya@fernhill.example', 'Hi')", /contact_requests_email_sane/],
    ["a message over 5000 characters is refused", `insert into public.contact_requests (name, email, message) values ('Maya', 'maya@fernhill.example', repeat('x', 5001))`, /contact_requests_message_sane/],
    ["an unknown contact status is refused", "insert into public.contact_requests (name, email, message, status) values ('Maya', 'maya@fernhill.example', 'Hi', 'spam')", /contact_requests_status_known/],
    ["an access name over 60 characters is refused", "insert into public.access_requests (name, email) values (repeat('m', 61), 'maya@fernhill.example')", /access_requests_name_sane/],
    ["an approval needs its time", "insert into public.access_requests (name, email, status) values ('Maya', 'maya@fernhill.example', 'approved')", /access_requests_decided/],
    ["an unknown decider is refused", "insert into public.access_requests (name, email, status, decided_at, decided_by) values ('Maya', 'maya@fernhill.example', 'approved', now(), 'robot')", /access_requests_by_known/],
    ["an unknown role is refused", `insert into public.job_applications (role, name, email, resume_path, resume_type, resume_bytes, consent_at) values ('ceo', 'Maya', 'maya@fernhill.example', '${PATH(1)}', 'application/pdf', 10, now())`, /job_applications_role_known/],
    ["a resume path from a person is refused", `insert into public.job_applications (role, name, email, resume_path, resume_type, resume_bytes, consent_at) values ('marketing-officer', 'Maya', 'maya@fernhill.example', '../cv.pdf', 'application/pdf', 10, now())`, /job_applications_path_shape/],
    ["a resume over 4 MB is refused", `insert into public.job_applications (role, name, email, resume_path, resume_type, resume_bytes, consent_at) values ('marketing-officer', 'Maya', 'maya@fernhill.example', '${PATH(2)}', 'application/pdf', 4194305, now())`, /job_applications_bytes_sane/],
    ["an html resume is refused", `insert into public.job_applications (role, name, email, resume_path, resume_type, resume_bytes, consent_at) values ('marketing-officer', 'Maya', 'maya@fernhill.example', '${PATH(3)}', 'text/html', 10, now())`, /job_applications_type_known/],
    ["a javascript link is refused", `insert into public.job_applications (role, name, email, link, resume_path, resume_type, resume_bytes, consent_at) values ('marketing-officer', 'Maya', 'maya@fernhill.example', 'javascript:alert(1)', '${PATH(4)}', 'application/pdf', 10, now())`, /job_applications_link_sane/],
    ["an application kept past 12 months is refused", `insert into public.job_applications (role, name, email, resume_path, resume_type, resume_bytes, consent_at, delete_after) values ('marketing-officer', 'Maya', 'maya@fernhill.example', '${PATH(5)}', 'application/pdf', 10, now(), now() + interval '2 years')`, /job_applications_kept/],
    ["an unknown hiring status is refused", `insert into public.job_applications (role, name, email, resume_path, resume_type, resume_bytes, consent_at, status) values ('marketing-officer', 'Maya', 'maya@fernhill.example', '${PATH(6)}', 'application/pdf', 10, now(), 'hired')`, /job_applications_status_known/],
  ];
  for (const [name, sql, pattern] of bad) await inTx(db, () => refused(db, name, sql, pattern));

  await inTx(db, async () => {
    equal("the request email kinds are allowed in the log", await srvOne(db, "kinds", `insert into public.email_log (kind, to_address) values ('access_received', 'a@b.example'), ('access_approved', 'a@b.example'),
      ('access_declined', 'a@b.example'), ('application_received', 'a@b.example'), ('admin_notice', 'a@b.example') returning 1`), 1);
  });
  await inTx(db, () => refused(db, "the older kinds stay checked", "insert into public.email_log (kind, to_address) values ('promo', 'a@b.example')", /email_log_kind_known/));
}

async function checkAccessAdd(db) {
  const add = (name, email) => srvOne(db, `add ${email}`, "select public.access_request_add($1, $2, $3, $4, $5)", [name, email, " Fernhill Creative ", "", "0123456789abcdef"]);
  equal("the first request from an address is added", await add(" Maya Collins ", " Maya@Fernhill.example "), "added");
  equal("a second request from the same address is not", await add("Someone else", "maya@fernhill.example"), "exists");
  const row = (await db.query("select name, email, company, use_case, status from public.access_requests")).rows;
  equal("the request is stored trimmed and lowercase, an empty line as null", row, [{ name: "Maya Collins", email: "maya@fernhill.example", company: "Fernhill Creative", use_case: null, status: "pending" }]);
}

async function checkCounts(db) {
  await db.query(`insert into public.contact_requests (name, email, message, status) values ('A', 'a@x.example', 'Hi', 'new'), ('B', 'b@x.example', 'Hi', 'new'), ('C', 'c@x.example', 'Hi', 'archived')`);
  await db.query(`insert into public.job_applications (role, name, email, resume_path, resume_type, resume_bytes, consent_at, status) values
    ('marketing-officer', 'Maya', 'maya@fernhill.example', '${PATH(7)}', 'application/pdf', 10, now(), 'interview')`);
  const counts = await srvOne(db, "counts", "select public.admin_request_counts()");
  equal("the counts read each tab by status", counts, { access: { pending: 1 }, hiring: { "marketing-officer:interview": 1 }, contact: { new: 2, archived: 1 } });
}

async function checkUpkeep(db) {
  // Old rows on each side of every promise.
  await db.query(`insert into public.contact_requests (name, email, message, created_at) values
    ('Old', 'old@x.example', 'Hi', now() - interval '13 months'), ('Kept', 'kept@x.example', 'Hi', now() - interval '11 months')`);
  await db.query(`insert into public.access_requests (name, email, status, decided_at, decided_by, created_at) values
    ('Old', 'old@x.example', 'declined', now() - interval '13 months', 'panel', now() - interval '14 months'),
    ('Decided late', 'late@x.example', 'approved', now() - interval '1 month', 'panel', now() - interval '14 months'),
    ('Waiting', 'wait@x.example', 'pending', null, null, now() - interval '13 months')`);
  await db.query(`insert into public.job_applications (role, name, email, resume_path, resume_type, resume_bytes, consent_at, created_at, delete_after) values
    ('software-engineer-intern', 'Old', 'old@x.example', '${PATH(8)}', 'application/pdf', 10, now() - interval '13 months', now() - interval '13 months', now() - interval '1 month')`);
  await db.query(`insert into storage.objects (bucket_id, name, created_at) values
    ('resumes', '${PATH(7)}', now() - interval '2 hours'), ('resumes', '${PATH(8)}', now() - interval '13 months'),
    ('resumes', '${PATH(9)}', now() - interval '2 hours'), ('resumes', '${PATH(10)}', now() - interval '5 minutes'),
    ('memory', 'someone/memory.coere', now() - interval '2 years')`);

  const first = await srvOne(db, "upkeep", "select public.requests_upkeep()");
  equal("the upkeep keeps the 12 month promises", [first?.due, first?.contact, first?.access, first?.applications], [true, 1, 2, 1]);
  equal("it lists the resume files no row points to, older than an hour, in no other bucket", first?.orphans, [PATH(8), PATH(9)]);
  equal("the rows left are the ones still within their time", (await db.query("select email from public.access_requests order by email")).rows.map((r) => r.email), ["late@x.example", "maya@fernhill.example"]);
  equal("a live application keeps its file", await one(db, "kept app", "select count(*)::int from public.job_applications"), 1);
  equal("a second call within the hour does nothing", await srvOne(db, "upkeep again", "select public.requests_upkeep()"), { due: false });
}

export async function checkRequests(bootDatabase, sql) {
  const db = await boot(bootDatabase, sql);
  await checkShape(db);
  await checkAccessAdd(db);
  await checkCounts(db);

  // A rerun over real rows keeps them and changes nothing.
  const before = await schemaFingerprint(db);
  const counts = async () => (await db.query(`select ${REQUEST_TABLES.map((t) => `(select count(*)::int from public.${t}) as ${t}`).join(", ")}`)).rows[0];
  const had = await counts();
  for (const file of sql) await db.exec(file);
  checkSameFingerprint("section R: a rerun over real rows changes nothing", before, await schemaFingerprint(db));
  equal("section R: a rerun keeps every row", await counts(), had);

  await checkUpkeep(db);
  await db.close();
}
