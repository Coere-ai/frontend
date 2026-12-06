// Checks of migration 20261217000000_google_sign_up_hook: the Before User
// Created hook lets email sign ups through, lets a Google user through only
// with an approved access request or a waiting sign up pass, uses a pass
// once, and only Supabase Auth may call it. Runs on a database of its own.

import { createHash } from "node:crypto";

import { as, check, equal, one, refused } from "./harness.mjs";

const ADDRESS = "203.0.113.7";
const hash = (a) => createHash("sha256").update(a).digest("hex");
const event = (provider, email, address = ADDRESS) =>
  JSON.stringify({ metadata: { uuid: "8b34dcdd-9df1-4c10-850a-b3277c653040", time: "2026-12-06T12:00:00Z", name: "before-user-created", ip_address: address }, user: { email, app_metadata: { provider, providers: [provider] }, user_metadata: {} } });
const hook = (db, provider, email, address) => as(db, "supabase_auth_admin", null, () => one(db, "hook", "select public.hook_before_user_created($1::jsonb)", [event(provider, email, address)]));
const allowed = (out) => out && Object.keys(out).length === 0;
const refusal = (out) => out?.error?.http_code === 403 && typeof out.error.message === "string";
const issue = (db, h) => as(db, "service_role", null, () => one(db, "issue", "select public.google_sign_up_pass_issue($1)", [h]));

export async function checkGoogleHook(bootDatabase, sql) {
  const db = await bootDatabase();
  for (const file of sql) await db.exec(file);
  await db.query("grant usage on schema public to supabase_auth_admin");

  check("an email sign up passes", allowed(await hook(db, "email", "maya@fernhill.example")));
  check("a Google user with nothing is refused", refusal(await hook(db, "google", "maya@fernhill.example")));
  check("another provider is refused", refusal(await hook(db, "github", "maya@fernhill.example")));

  await db.query("insert into public.access_requests (name, email) values ('Maya', 'maya@fernhill.example')");
  check("a pending request does not let a Google user in", refusal(await hook(db, "google", "maya@fernhill.example")));
  await db.query("update public.access_requests set status = 'approved', decided_at = now() where email = 'maya@fernhill.example'");
  check("an approved request lets a Google user in", allowed(await hook(db, "google", "Maya@Fernhill.example")));

  equal("the site writes a pass", await issue(db, hash(ADDRESS)), true);
  equal("a pass that is not a hash is not written", await issue(db, "nope"), false);
  check("a pass for another address does not count", refusal(await hook(db, "google", "lena@example.com", "198.51.100.2")));
  check("a waiting pass lets a Google user in", allowed(await hook(db, "google", "lena@example.com")));
  check("a pass is used once", refusal(await hook(db, "google", "omar@example.com")));
  await issue(db, hash(ADDRESS));
  await db.query("update public.google_sign_up_passes set expires_at = now() - interval '1 minute' where used_at is null");
  check("a pass past its 10 minutes does not count", refusal(await hook(db, "google", "omar@example.com")));

  for (const role of ["anon", "authenticated"]) {
    await as(db, role, null, () => refused(db, `${role} may not call the hook`, `select public.hook_before_user_created('{}'::jsonb)`, /permission denied/));
    await as(db, role, null, () => refused(db, `${role} may not write a pass`, `select public.google_sign_up_pass_issue('${hash(ADDRESS)}')`, /permission denied/));
    await as(db, role, null, () => refused(db, `${role} may not read passes`, "select * from public.google_sign_up_passes", /permission denied/));
  }
  await db.close();
}
