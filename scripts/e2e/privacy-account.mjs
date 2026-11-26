// The privacy controls on /account, on the screenshot stack (a stand in for
// Supabase with its made up world, and the real site on next dev), as Maya
// Collins of Fernhill Creative. It checks that:
//
//   * Download my data gives a JSON file with her username and her rows,
//     and no token hash, no placeholder address and no one else's row;
//   * Download memory file sends a signed in browser to a signed link, and a
//     signed out one gets 401 from both routes;
//   * a refused download shows its line on the page, and a long history
//     streams whole past the 4.5 MB a buffered answer may hold;
//   * with usage statistics shared, her POST /api/v1/events is stored, and
//     after Do not share the next one stores nothing;
//   * Delete my usage statistics removes her rollup rows and cuts her off
//     the raw counts;
//   * a sign up that sends Sec-GPC: 1 starts with usage statistics off, and
//     one without starts with them on, and the sign up page says which.
//
// It takes the consent-account and consent-signup pictures, light and dark,
// at 1440 and 390.
//
//   node scripts/e2e/privacy-account.mjs [--port 3240] [--shots <dir>] [--coere-v2 ../coere-v2]
//
// Every person here is made up. Nothing reaches a live service.

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startStack } from "../screenshots/lib/stack.mjs";
import { loadPlaywright } from "../screenshots/lib/playwright.mjs";
import { MAYA, accountEmail } from "../screenshots/seed/people.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([a-z0-9-]+)(?:=(.*))?$/.exec(argv[i]);
    if (!m) throw new Error(`unknown argument ${argv[i]}`);
    out[m[1]] = m[2] ?? argv[++i];
  }
  return out;
}

const a = args(process.argv.slice(2));
const port = Number(a.port ?? 3240);
const shots = a.shots ? resolve(a.shots) : null;
const coereV2 = resolve(a["coere-v2"] ?? process.env.COERE_V2 ?? join(ROOT, "../coere-v2"));
const playwright = loadPlaywright(coereV2);
if (shots) mkdirSync(shots, { recursive: true });

const results = [];
const step = async (name, fn) => {
  const started = Date.now();
  await fn();
  results.push(name);
  console.log(`ok ${results.length} ${name} (${Date.now() - started} ms)`);
};

const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
const count = async (db, sql, params) => Number((await one(db, sql, params)).n);

/** A choice already made, so the cookie banner covers none of the pictures. */
const chooseCookies = (context, base) => context.addCookies([{ name: "coere_consent", value: `1.0.0.${Math.floor(Date.now() / 1000)}`, url: base, sameSite: "Lax" }]);

async function signIn(page, base, who) {
  await page.goto(`${base}/sign-in?next=%2Faccount`);
  await page.getByLabel("Username").fill(who.username);
  await page.getByLabel("Password", { exact: true }).fill(who.password);
  await page.getByRole("button", { name: /^Sign in$/ }).click();
  await page.waitForURL(/\/account$/, { timeout: 60_000 });
}

async function picture(browser, base, path, name, { signedIn }) {
  if (!shots) return;
  for (const scheme of ["light", "dark"]) {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: scheme, ...(width < 600 ? { isMobile: true, hasTouch: true } : {}) });
      await chooseCookies(context, base);
      const page = await context.newPage();
      if (signedIn) await signIn(page, base, MAYA);
      await page.goto(`${base}${path}`, { waitUntil: "load" });
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
      await page.addStyleTag({ content: "nextjs-portal, [data-nextjs-toast], [data-next-badge-root] { display: none !important; }" });
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(scroll <= 0, `${path} scrolls sideways at ${width}: ${scroll}px`);
      if (name === "consent-account") {
        await page.locator("#your-data").scrollIntoViewIfNeeded();
        await page.locator("#your-data").screenshot({ path: join(shots, `${name}-${scheme}-${width}.png`) });
        await page.locator("#usage-statistics").screenshot({ path: join(shots, `${name}-usage-${scheme}-${width}.png`) });
      } else {
        await page.screenshot({ path: join(shots, `${name}-${scheme}-${width}.png`), fullPage: true });
      }
      await context.close();
    }
  }
}

const stack = await startStack({ port, user: "owner", password: randomBytes(12).toString("hex") });
const base = stack.next.url;
const db = stack.fake.db;
const browser = await playwright.chromium.launch();
try {
  const maya = await one(db, "select id from public.profiles where username = $1", [MAYA.username]);
  assert.ok(maya, "Maya is in the made up world");
  const mayaId = maya.id;

  // A browser of hers, as /connect would make it, so the events route takes her counts.
  const token = `coere_dev_${randomBytes(32).toString("base64url")}`;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await db.query(
    "insert into public.devices (user_id, name, token_hash, token_hint, extension_id, extension_version) values ($1, 'Chrome on macOS', $2, $3, 'kfpnhnhmcmhdhlbkdmlnoeiogdgnfoap', '4.1.0')",
    [mayaId, tokenHash, token.slice(-4)],
  );
  // Her memory copy, as an upload would leave it.
  await db.query(
    "insert into public.memory_files (user_id, object_path, bytes, digest, format_version, generator_version, memories, entities, links, chats, sections) values ($1, $2, 48210, 'sha256-maya', '2.0', '4.1.0', 120, 40, 70, 40, 8) on conflict (user_id) do nothing",
    [mayaId, `${mayaId}/memory.coere`],
  );
  await db.query("insert into storage.objects (bucket_id, name, metadata) values ('memory', $1, $2) on conflict do nothing", [`${mayaId}/memory.coere`, JSON.stringify({ size: 48210, mimetype: "application/zip" })]);

  const send = (events) =>
    fetch(`${base}/api/v1/events`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ events }) });
  const hour = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString();
  const batch = [
    { kind: "extract_chat", count: 3, ai: "claude", hour },
    { kind: "transfer", count: 1, ai: "chatgpt", hour, tokensSaved: 900, tokensSent: 1200 },
  ];

  await step("signed out, both routes answer 401", async () => {
    for (const path of ["/api/account/export", "/api/account/memory-file"]) {
      const res = await fetch(`${base}${path}`, { redirect: "manual" });
      assert.equal(res.status, 401, path);
    }
  });

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, ignoreHTTPSErrors: true });
  await chooseCookies(context, base);
  const page = await context.newPage();
  page.on("dialog", (d) => void d.accept());
  await signIn(page, base, MAYA);

  await step("with usage statistics shared, her counts are stored", async () => {
    await page.goto(`${base}/account`);
    await page.locator("#usage-statistics").getByText("Shared").first().waitFor();
    const before = await count(db, "select count(*) as n from public.app_events where user_id = $1", [mayaId]);
    const res = await send(batch);
    assert.equal(res.status, 204);
    assert.equal(await count(db, "select count(*) as n from public.app_events where user_id = $1", [mayaId]), before + 2);
    assert.ok((await count(db, "select count(*) as n from public.activity_daily_user where user_id = $1", [mayaId])) > 0);
    assert.ok((await count(db, "select count(*) as n from public.activity_user_hours where user_id = $1", [mayaId])) > 0);
  });

  await step("Your data shows what coere.ai keeps for her", async () => {
    await page.reload();
    const part = page.locator("#your-data");
    await part.getByText(MAYA.username).first().waitFor();
    await part.getByText("48 KB, 120 memories").waitFor();
    await part.getByText(/3 chats saved/).waitFor();
  });

  await step("Download my data gives JSON with her username and no token hash", async () => {
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#your-data").getByRole("link", { name: "Download", exact: true }).click()]);
    assert.match(download.suggestedFilename(), /^coere-account-\d{4}-\d{2}-\d{2}\.json$/);
    const text = readFileSync(await download.path(), "utf8");
    const file = JSON.parse(text);
    assert.equal(file.account.username, MAYA.username);
    assert.equal(file.organization?.name, "Fernhill Creative");
    assert.ok(file.tables.devices.length >= 1);
    assert.ok(file.tables.app_events.length >= 2);
    assert.ok(!text.includes("token_hash") && !text.includes(tokenHash), "no device token hash");
    assert.ok(!text.includes("token_hint"), "no token hint");
    assert.ok(!text.includes(accountEmail(MAYA)), "no placeholder address");
    const others = (await db.query("select id from public.profiles where id <> $1 limit 50", [mayaId])).rows.map((r) => r.id);
    for (const id of others) assert.ok(!text.includes(id), "no other person's id");
  });

  await step("Download memory file goes to a signed link", async () => {
    const res = await page.request.get(`${base}/api/account/memory-file`, { maxRedirects: 0 });
    assert.equal(res.status(), 302);
    const to = res.headers().location ?? "";
    assert.ok(to.includes("/object/sign/") && to.includes(`${mayaId}/memory.coere`), "a signed link to her own file");
    assert.equal(res.headers()["cache-control"], "no-store");
  });

  await step("Download memory file on the page opens her signed link", async () => {
    await page.goto(`${base}/account`);
    const [request] = await Promise.all([
      page.waitForRequest((r) => r.url().includes("/object/sign/"), { timeout: 30_000 }),
      page.locator("#your-data").getByRole("link", { name: "Download memory file" }).click(),
    ]);
    assert.ok(request.url().includes(`${mayaId}/memory.coere`), "her own file");
  });

  await step("a refused download says why on the page", async () => {
    await page.goto(`${base}/account`);
    await page.route("**/api/account/export", (r) =>
      r.fulfill({ status: 429, headers: { "content-type": "application/json", "retry-after": "1500" }, body: JSON.stringify({ error: "rate_limited" }) }),
    );
    await page.locator("#your-data").getByRole("link", { name: "Download", exact: true }).click();
    await page.locator("#your-data").getByText("You downloaded this five times this hour. Try again in 25 minutes.").waitFor();
    await page.unroute("**/api/account/export");
  });

  await step("a long history downloads whole, streamed past 4.5 MB", async () => {
    // 15,000 metered calls, about what a year of heavy use leaves.
    await db.query(
      `insert into public.usage_events (user_id, kind, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_micros, status, duration_ms, request_id, created_at)
       select $1, 'message', 'claude-haiku-4-5-20251001', 12480, 1912, 4096, 8192, 21734, 200, 8431, 'req_011CV' || lpad(g::text, 19, '0'), now() - make_interval(mins => g)
         from generate_series(1, 15000) g`,
      [mayaId],
    );
    const res = await page.request.get(`${base}/api/account/export`);
    assert.equal(res.status(), 200);
    assert.equal(res.headers()["content-length"], undefined, "no length, so the body streams");
    const body = await res.body();
    assert.ok(body.byteLength > 4_500_000, `${body.byteLength} bytes`);
    const file = JSON.parse(body.toString("utf8"));
    assert.ok(file.tables.usage_events.length >= 15_000);
    assert.deepEqual(file.cut_short, []);
    await db.query("delete from public.usage_events where user_id = $1 and request_id like 'req_011CV%'", [mayaId]);
  });

  await step("after Do not share, her next counts store nothing", async () => {
    await page.goto(`${base}/account`);
    await page.locator("#usage-statistics").getByRole("button", { name: "Do not share" }).click();
    await page.locator("#usage-statistics").getByText("Coere no longer shares usage statistics.", { exact: false }).waitFor();
    assert.equal((await one(db, "select share_usage from public.profiles where id = $1", [mayaId])).share_usage, false);
    const before = await count(db, "select count(*) as n from public.app_events where user_id = $1", [mayaId]);
    const rollups = await count(db, "select coalesce(sum(uses), 0) as n from public.activity_daily_user where user_id = $1", [mayaId]);
    const res = await send(batch);
    assert.equal(res.status, 204);
    assert.equal(await count(db, "select count(*) as n from public.app_events where user_id = $1", [mayaId]), before);
    assert.equal(await count(db, "select coalesce(sum(uses), 0) as n from public.activity_daily_user where user_id = $1", [mayaId]), rollups);
  });

  await step("Delete my usage statistics removes her rollup rows", async () => {
    await page.locator("#usage-statistics").getByRole("button", { name: "Delete" }).click();
    await page.locator("#usage-statistics").getByText("Your usage statistics are deleted.").waitFor();
    assert.equal(await count(db, "select count(*) as n from public.activity_daily_user where user_id = $1", [mayaId]), 0);
    assert.equal(await count(db, "select count(*) as n from public.activity_user_hours where user_id = $1", [mayaId]), 0);
    assert.equal(await count(db, "select count(*) as n from public.app_events where user_id = $1", [mayaId]), 0);
    const totals = await one(db, "select chats_saved, transfers, cost_micros from public.user_totals where user_id = $1", [mayaId]);
    assert.equal(Number(totals.chats_saved), 0);
    assert.equal(Number(totals.transfers), 0);
  });
  await context.close();

  await step("a sign up with Sec-GPC: 1 starts with usage statistics off", async () => {
    for (const [gpc, username, line, share] of [
      [true, "owen_hartley", "off, since your browser asks", false],
      [false, "priya_lindqvist", "usage statistics shared", true],
    ]) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...(gpc ? { extraHTTPHeaders: { "Sec-GPC": "1" } } : {}) });
      await chooseCookies(ctx, base);
      const p = await ctx.newPage();
      await p.goto(`${base}/sign-up`);
      await p.getByText(line, { exact: false }).first().waitFor();
      // The labels carry their hints, so the fields go by id.
      await p.locator("#username").fill(username);
      await p.locator("#password").fill("lantern-orchard-harbor");
      await p.locator("#confirm").fill("lantern-orchard-harbor");
      await p.getByRole("button", { name: "Create account" }).click();
      await p.waitForURL((u) => !u.pathname.endsWith("/sign-up"), { timeout: 60_000 });
      const row = await one(db, "select share_usage from public.profiles where username = $1", [username]);
      assert.equal(row?.share_usage, share, username);
      await ctx.close();
    }
  });

  await step("pictures", async () => {
    // Maya shares again, so the pictures show the usual state.
    await db.query("update public.profiles set share_usage = true where id = $1", [mayaId]);
    await picture(browser, base, "/account", "consent-account", { signedIn: true });
    await picture(browser, base, "/sign-up", "consent-signup", { signedIn: false });
  });
  console.log(`${results.length} steps passed`);
} finally {
  await browser.close();
  await stack.stop();
}
