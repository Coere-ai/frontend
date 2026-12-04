// The growth round end to end on the real site, served by `next dev`,
// against the screenshot tool's stand in for Supabase and its made up world
// (scripts/screenshots). It makes invites on /admin/custom, opens one in its
// own language, presses Get started, sends an install ping as the extension
// does, follows /connect with the install id to sign up, makes the account
// with the email code from the local sink (a wrong one first, which the six
// boxes clear), and checks the invite gave Coere Premium with its raised
// ceiling. The new account also came through Maya
// Collins's referral link: a device and a finished first build qualify it,
// and Maya's Refer a friend shows the $5. On the way, the sign up gate
// meets a stale id and a removed install's id (a clear line, never a
// reload loop), takes the id an installed Coere names once, and a malformed
// /r/ link goes home. Last, the goodbye page records a removal and its
// reason. Invite only goes on from Custom: sign up then shows no form
// without an invite, a referral alone is not enough, a typed invite opens
// the install gate, an existing account keeps working, and it goes off
// again from Launch. The welcome page is checked to be one screen at
// 1440x900, 1280x720 and 390x844, and its install button to go nowhere
// while no store listing is set. With --shots it takes the pictures of the
// welcome page (three sizes and reduced motion), the goodbye page, the sign
// up gate and invite only, Refer a friend and Custom. No code or link is
// readable in any picture.
//
//   NODE_PATH=$(npm root -g) node scripts/e2e/growth.mjs [--port 3240] [--shots <dir>]
//
// The stand in proves the site's flow; it proves nothing about the live
// database, which db:check covers.

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PUBLISHABLE_KEY, SECRET_KEY, startFakeSupabase } from "../screenshots/fake-supabase/server.mjs";
import { codeFor, passSignInCode, typeCode } from "../screenshots/lib/email-code.mjs";
import { startNext } from "../screenshots/lib/next.mjs";
import { loadPlaywright } from "../screenshots/lib/playwright.mjs";
import { MAYA } from "../screenshots/seed/people.mjs";
import { seed } from "../screenshots/seed/index.mjs";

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
const playwright = loadPlaywright(resolve(a["coere-v2"] ?? process.env.COERE_V2 ?? join(ROOT, "../coere-v2")));
if (shots) mkdirSync(shots, { recursive: true });

const ADMIN_USER = "operator";
const ADMIN_PASSWORD = randomBytes(18).toString("base64url");
const SAM = { username: "sam_rivera", email: "sam@fernhillcreative.co", password: "harbor-lantern-quiet-41" };
const EXT = "kfpnhnhmcmhdhlbkdmlnoeiogdgnfoap";
const CHROME_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

const results = [];
const step = async (name, fn) => {
  const started = Date.now();
  await fn();
  results.push(name);
  console.log(`ok ${results.length} ${name} (${Date.now() - started} ms)`);
};

/** A fresh install id: a UUIDv7 made now (or at `at`), as the v4 extension makes one. */
function installId(at = Date.now()) {
  const hex = at.toString(16).padStart(12, "0");
  const r = randomBytes(10).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7${r.slice(0, 3)}-${"89ab"[parseInt(r[3], 16) % 4]}${r.slice(4, 7)}-${r.slice(7, 19)}`;
}

async function shot(page, name, o = {}) {
  if (!shots) return;
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(shots, `${name}.png`), fullPage: o.full ?? true });
  console.log(`   picture ${name}.png`);
}

/**
 * Opens a page and waits for what it should show. next dev reloads open
 * pages when it compiles a new one, so a page that loses its state that way
 * is opened once more.
 */
async function openTo(page, url, what) {
  for (let tries = 0; ; tries++) {
    // The same address with only a #part changed would not load the page again.
    if (page.url().split("#")[0] === url.split("#")[0]) await page.goto("about:blank");
    // A load next dev starts on its own (after it compiled something) aborts this one; the page is opened again below.
    await page.goto(url).catch((error) => {
      if (!/ERR_ABORTED|frame was detached/.test(error.message)) throw error;
    });
    await page.waitForLoadState("networkidle").catch(() => {});
    try {
      await what(page).waitFor({ timeout: 15_000 });
      return;
    } catch (error) {
      if (tries >= 2) {
        console.error("   at", page.url(), JSON.stringify((await page.locator("main").innerText().catch(() => "")).slice(0, 2500)));
        throw error;
      }
    }
  }
}

/**
 * Presses something and waits for the database to show it took. A press
 * lost to a next dev reload is made again, on the page opened once more.
 */
async function pressUntil(press, done, reopen) {
  for (let tries = 0; tries < 3; tries++) {
    await press().catch(() => {});
    for (let i = 0; i < 20; i++) {
      if (await done()) return;
      await new Promise((r) => setTimeout(r, 500));
    }
    await reopen();
  }
  assert.fail("the press never took");
}

/**
 * Watches a page for next dev's own work: it compiles a route the first time
 * it is asked for, then rebuilds and may load the open page again. A click
 * whose navigation meets that load is dropped and the page stays where it
 * was. Start the watch, ask for what will compile, then wait until no
 * rebuild is in flight and the page has not loaded for a second.
 */
function devQuiet(page) {
  let busy = false;
  let last = Date.now();
  const onConsole = (m) => {
    const t = m.text();
    if (t.includes("[Fast Refresh] rebuilding")) busy = true;
    if (t.includes("[Fast Refresh] done")) busy = false;
    last = Date.now();
  };
  const onLoad = (f) => {
    if (f === page.mainFrame()) last = Date.now();
  };
  page.on("console", onConsole);
  page.on("framenavigated", onLoad);
  return async () => {
    for (let i = 0; i < 300 && (busy || Date.now() - last < 1000); i++) await page.waitForTimeout(100);
    page.off("console", onConsole);
    page.off("framenavigated", onLoad);
  };
}

/** Answers the cookie banner (Reject all), so it covers nothing in a picture. */
async function noBanner(page) {
  const reject = page.getByRole("button", { name: "Reject all" });
  // The banner shows once the page's script runs.
  if (await reject.waitFor({ timeout: 8_000 }).then(() => true, () => false)) {
    await reject.click();
    await reject.waitFor({ state: "hidden" }).catch(() => {});
  }
}

/** Hides every code and link on a page before a picture. */
const hideCodes = (page) =>
  page.addStyleTag({ content: "[data-invite-code] code, [data-invite-link] input, #referral-link { color: transparent !important; text-shadow: 0 0 9px rgba(255,255,255,.55) !important; }" });

const now = Date.now();
const fake = await startFakeSupabase();
// Reads go straight to the database. Writes and role changes go through the stand in's REST with the
// server's key, in its queue, so none lands inside a transaction another request has open.
const sql = (text, params = []) => fake.db.query(text, params).then((r) => r.rows);
const rest = (method, path, body) =>
  new Promise((done, fail) => {
    const req = httpsRequest(`${fake.url}${path}`, {
      method,
      ca: fake.tls.cert,
      headers: { apikey: SECRET_KEY, authorization: `Bearer ${SECRET_KEY}`, "content-type": "application/json", prefer: "return=representation" },
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        if (res.statusCode >= 300) return fail(new Error(`${method} ${path} ${res.statusCode} ${text}`));
        done(text ? JSON.parse(text) : null);
      });
    });
    req.on("error", fail);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
const sinkDir = mkdtempSync(join(tmpdir(), "coere-growth-mail-"));
let next;
let browser;
try {
  await seed(fake, now);
  next = await startNext({
    port,
    env: {
      SUPABASE_URL: fake.url,
      NODE_EXTRA_CA_CERTS: fake.tls.certPath,
      SUPABASE_SECRET_KEY: SECRET_KEY,
      SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
      SECURITY_SALT: randomBytes(24).toString("hex"),
      USER: ADMIN_USER,
      PASSWORD: ADMIN_PASSWORD,
      EMAIL_SINK_DIR: sinkDir,
      COERE_SCREENSHOTS: "1",
    },
  });
  const base = next.url;
  browser = await playwright.chromium.launch();
  const context = (o = {}) =>
    // A desktop Chrome's user agent: headless Chromium names itself, and the growth routes skip it as a bot, as they should.
    browser.newContext({ userAgent: CHROME_UA, viewport: { width: o.width ?? 1440, height: o.height ?? (o.width && o.width < 600 ? 844 : 900) }, colorScheme: "dark", ...(o.width && o.width < 600 ? { isMobile: true, hasTouch: true } : {}), ...(o.ip ? { extraHTTPHeaders: { "x-forwarded-for": o.ip } } : {}) });

  // The operator ------------------------------------------------------------------------
  const admin = await context();
  const ap = await admin.newPage();
  if (process.env.GROWTH_DEBUG) {
    ap.on("framenavigated", (f) => f === ap.mainFrame() && console.log("   [admin] navigated", f.url()));
    ap.on("console", (m) => console.log("   [admin console]", m.type(), m.text().slice(0, 300)));
  }
  const links = {};
  await step("the operator signs in and opens Custom", async () => {
    await ap.goto(`${base}/admin`);
    await ap.fill("#username", ADMIN_USER);
    await ap.fill("#password", ADMIN_PASSWORD);
    await ap.click("button[type=submit]");
    await ap.getByRole("button", { name: "Sign out" }).waitFor({ timeout: 60_000 });
    await ap.goto(`${base}/admin/custom`);
    await ap.waitForLoadState("networkidle");
    await ap.getByRole("heading", { name: "New invite" }).waitFor({ timeout: 60_000 });
  });

  // The panel's dropdowns (src/components/ui/select.tsx) are picked as a person picks them: open, then press the option.
  const choose = async (id, label) => {
    await ap.click(`#${id}`);
    await ap.getByRole("option", { name: label, exact: true }).click();
  };
  const LANGUAGE = { en: "English", es: "Español" };
  const makeInvite = async (o) => {
    await ap.fill("#inv-name", o.name);
    // Everything but the name is folded under More options.
    const more = ap.getByRole("button", { name: "More options" });
    if ((await more.getAttribute("aria-expanded")) !== "true") await more.click();
    if (o.company) await ap.fill("#inv-company", o.company);
    if (o.note) await ap.fill("#inv-note", o.note);
    await choose("inv-lang", LANGUAGE[o.lang]);
    await choose("inv-duration", "A number of months");
    await ap.fill("#inv-months", String(o.months));
    if (o.ceiling) await ap.fill("#inv-ceiling", o.ceiling);
    const field = ap.locator("#inv-link");
    const before = (await field.count()) ? await field.inputValue() : "";
    await ap.getByRole("button", { name: "Make the link" }).click();
    await ap.waitForFunction((was) => {
      const el = document.querySelector("#inv-link");
      return el instanceof HTMLInputElement && el.value !== "" && el.value !== was;
    }, before, { timeout: 30_000 });
    const link = await field.inputValue();
    assert.match(link, /^https:\/\/www\.coere\.ai\/welcome\/[0-9A-Za-z]{22}$/);
    return new URL(link).pathname;
  };

  await step("an invite for Maya in English, and one in Spanish with 3 months and a $25 ceiling", async () => {
    links.maya = await makeInvite({ name: "Maya", company: "Fernhill Creative", lang: "en", months: 12, note: "Thank you for all the early feedback on Coere.\nThis one is on us. Tell me what you build with it." });
    links.sam = await makeInvite({ name: "Sam", company: "Fernhill Creative", lang: "es", months: 3, ceiling: "25", note: "Bienvenido a Coere." });
    await ap.reload();
    await ap.locator("[data-invite-row]").filter({ hasText: "Sam" }).first().waitFor({ timeout: 30_000 });
    const rows = await sql("select name, lang, opens, uses, plan_id, ceiling_micros from public.growth_invites order by id");
    assert.deepEqual(rows.map((r) => [r.name, r.lang, r.opens, r.uses, r.plan_id]), [["Maya", "en", 0, 0, "premium"], ["Sam", "es", 0, 0, "premium"]]);
    assert.equal(Number(rows[1].ceiling_micros), 25_000_000);
    assert.equal(await ap.locator('[data-invite-row="Not opened"]').count(), 2);
  });

  // Maya's referral link ------------------------------------------------------------------
  let referral = "";
  const maya = await context({ ip: "203.0.113.41" });
  const mp = await maya.newPage();
  await step("Maya signs in and finds her referral link on her account page", async () => {
    await mp.goto(`${base}/sign-in`);
    await mp.getByLabel("Username or email").fill(MAYA.username);
    await mp.getByLabel("Password", { exact: true }).fill(MAYA.password);
    const since = Date.now();
    await mp.getByRole("button", { name: "Sign in", exact: true }).click();
    await passSignInCode(mp, { sinkDir, email: MAYA.email, since });
    await openTo(mp, `${base}/account#refer`, (p) => p.locator("#referral-link"));
    referral = await mp.locator("#referral-link").inputValue();
    assert.match(referral, /^https:\/\/www\.coere\.ai\/r\/[0-9a-hjkmnp-tv-z]{8}$/);
    await mp.getByText("No one has used your link yet.").waitFor();
  });

  // Sam: the referral, the invite, the store and the extension --------------------------------
  const sam = await context({ ip: "198.51.100.23" });
  const sp = await sam.newPage();
  const install = installId();
  await step("Sam opens Maya's link, then his invite, which opens in Spanish", async () => {
    await sp.goto(`${base}${new URL(referral).pathname}`);
    assert.equal(new URL(sp.url()).pathname, "/");
    await sp.goto(`${base}${links.sam}`);
    await sp.waitForURL(new RegExp(`/es${links.sam}$`), { timeout: 20_000 }).catch(async (e) => {
      console.error("at", sp.url(), JSON.stringify((await sp.content()).slice(0, 3000)));
      throw e;
    });
    await sp.getByText("Coere Premium es tuyo gratis.").waitFor();
    await sp.getByRole("heading", { name: /Sam/ }).waitFor();
    // The page's script posts the open once it runs; next dev may still be compiling it.
    let opens = 0;
    for (let i = 0; i < 60 && opens === 0; i++) {
      await sp.waitForTimeout(500);
      opens = (await sql("select opens from public.growth_invites where name = 'Sam'"))[0].opens;
    }
    assert.equal(opens, 1, "the open is counted once, by script");
    const cookies = await sam.cookies();
    assert.ok(cookies.some((c) => c.name === "coere_growth" && c.httpOnly), "the growth cookie is set, HttpOnly");
  });

  await step("a link preview with a bot's user agent counts nothing", async () => {
    const res = await fetch(`${base}/api/growth/open`, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)" },
      body: JSON.stringify({ kind: "invite", code: links.sam.split("/").pop() }),
    });
    assert.equal(res.status, 204);
    assert.equal((await sql("select opens from public.growth_invites where name = 'Sam'"))[0].opens, 1);
  });

  await step("with no store listing yet, the install button is a real button that goes nowhere", async () => {
    const button = sp.getByRole("button", { name: "Instalar desde Chrome Web Store" });
    await sp.locator('[data-invite-stage][data-phase="final"]').waitFor({ timeout: 30_000 });
    await button.waitFor();
    const before = sp.url();
    await button.click();
    await sp.waitForTimeout(1500);
    assert.equal(sp.url(), before, "pressing it navigates nowhere");
    assert.equal((await sql("select count(*)::int as n from public.growth_events where kind = 'invite_started'"))[0].n, 0);
  });

  await step("the welcome page is one screen with no scrolling, at 1440x900, 1280x720 and 390x844", async () => {
    for (const [width, height] of [[1440, 900], [1280, 720], [390, 844]]) {
      const c = await context({ width, height });
      const p = await c.newPage();
      await p.goto(`${base}${links.maya}`);
      await p.locator('[data-invite-stage][data-phase="final"]').waitFor({ timeout: 60_000 });
      const dims = await p.evaluate(() => ({ doc: document.documentElement.scrollHeight, view: innerHeight, docW: document.documentElement.scrollWidth, viewW: innerWidth, footer: !!document.querySelector("footer")?.checkVisibility() }));
      assert.deepEqual(dims, { doc: height, view: height, docW: width, viewW: width, footer: false }, `${width}x${height}`);
      await c.close();
    }
  });

  await step("Get started keeps the invite and lands on /install", async () => {
    // The store listing is not set in this run, so the route is opened as the button will open it once it is.
    const quiet = devQuiet(sp);
    for (const path of ["/api/growth/start?invite=nope", "/install"]) await fetch(`${base}${path}`, { redirect: "manual", headers: { "user-agent": CHROME_UA } });
    await quiet();
    await sp.goto(`${base}/api/growth/start?invite=${links.sam.split("/").pop()}`);
    await sp.waitForURL(/\/install$/, { timeout: 60_000 });
    assert.equal((await sql("select count(*)::int as n from public.growth_events where kind = 'invite_started'"))[0].n, 1);
  });

  await step("sign up without Coere says Install Coere first, with the saved invite", async () => {
    await sp.goto(`${base}/sign-up`);
    await sp.getByRole("heading", { name: "Install Coere first" }).waitFor();
    await sp.getByText("Your invite is saved in this browser.").waitFor();
  });

  // The gate never loops. A stale id: made 3 days ago, its ping never landed.
  const watchLoads = (page) => {
    const loads = [];
    page.on("framenavigated", (f) => f === page.mainFrame() && loads.push(f.url()));
    return loads;
  };
  /** Coere in this browser, as far as the page can tell: coere.hello answers with `id`. */
  const withCoere = async (c, id) => {
    await c.addCookies([{ name: "coere_ext", value: EXT, url: base }]);
    await c.addInitScript(([ext, answerId]) => {
      window.chrome = window.chrome ?? {};
      window.chrome.runtime = {
        sendMessage(to, msg, cb) {
          setTimeout(() => cb(to === ext && msg?.type === "coere.hello" ? { ok: true, version: "4.0.3", build: 4, signedIn: false, userId: null, installId: answerId } : undefined), 50);
        },
      };
    }, [EXT, id]);
  };
  const stale = installId(Date.now() - 3 * 86_400_000);
  await step("a stale install id gets a clear line and a way forward, and the page never reloads itself", async () => {
    const c = await context({ ip: "198.51.100.71" });
    const p = await c.newPage();
    const loads = watchLoads(p);
    await openTo(p, `${base}/sign-up?i=${stale}`, (x) => x.getByRole("heading", { name: "Open Coere to make your account" }));
    await p.getByText("press Sign in", { exact: false }).waitFor();
    // next dev may load a page again once it compiled it (the same address); a loop would load new ones, with h=1.
    const shown = loads.length;
    await p.waitForTimeout(5_000);
    assert.ok(loads.slice(shown).every((u) => u === loads[shown - 1]), `nothing new after the page showed: ${loads.join(" ")}`);
    assert.ok(!loads.some((u) => u.includes("h=1")), "and none it made itself");
    assert.equal((await sql("select count(*)::int as n from public.growth_installs where install_id = $1", [stale]))[0].n, 0);
    await c.close();
  });

  await step("with Coere installed, the id its coere.hello names is taken once, and the form shows", async () => {
    const c = await context({ ip: "198.51.100.72" });
    await withCoere(c, stale);
    const p = await c.newPage();
    const loads = watchLoads(p);
    await p.goto(`${base}/sign-up?i=${stale}`);
    await p.waitForURL(/[?&]h=1/, { timeout: 60_000 });
    await p.getByRole("heading", { name: "Create your account" }).waitFor({ timeout: 60_000 });
    const shown = loads.length;
    await p.waitForTimeout(4_000);
    // next dev may load the new page once more after compiling the form; that is the same address, never a new one.
    assert.ok(loads.slice(shown).every((u) => u === loads[shown - 1]), `nothing new after the form showed: ${loads.join(" ")}`);
    assert.deepEqual([...new Set(loads)].map((u) => new URL(u).search.includes("h=1")), [false, true], `one reload of its own, once the id was taken: ${loads.join(" ")}`);
    assert.deepEqual((await sql("select first_seen, version, pinged_at from public.growth_installs where install_id = $1", [stale]))[0], { first_seen: "hello", version: "4.0.3", pinged_at: null });
    await c.close();
  });

  await step("a removed install's id gets its own line, and Coere naming it again changes nothing", async () => {
    const gone = installId(Date.now() - 2 * 86_400_000);
    await rest("POST", "/rest/v1/growth_installs", { install_id: gone, first_seen: "install", uninstalled_at: new Date().toISOString() });
    const c = await context({ ip: "198.51.100.73" });
    await withCoere(c, gone);
    const p = await c.newPage();
    const loads = watchLoads(p);
    await openTo(p, `${base}/sign-up?i=${gone}`, (x) => x.getByRole("heading", { name: "Add Coere to Chrome again" }));
    const shown = loads.length;
    await p.waitForTimeout(5_000);
    assert.ok(loads.slice(shown).every((u) => u === loads[shown - 1]), `nothing new after the page showed: ${loads.join(" ")}`);
    assert.ok(!loads.some((u) => u.includes("h=1")), "the server refused the removed install's id, so the page never reloaded");
    await c.close();
  });

  await step("a malformed referral link never fails: Next refuses the address, or the route goes home", async () => {
    // Next answers 400 itself for an escape it cannot decode; one that reaches the route reads as an unknown code.
    // %25 is a %: Next decodes it once, and the route's own decode used to throw on what was left (a 500).
    for (const path of ["/r/%", "/r/%E0%A4%A", "/r/%25", "/r/abcd%2525", "/r/%25E0%25A4%25A"]) {
      const res = await fetch(`${base}${path}`, { redirect: "manual", headers: { "user-agent": CHROME_UA } });
      assert.ok(res.status === 400 || res.status === 307, `${path} answered ${res.status}`);
      if (path.includes("%25")) assert.equal(res.status, 307, `${path} reaches the route, which goes home`);
      if (res.status === 307) assert.equal(new URL(res.headers.get("location"), base).pathname, "/", path);
      console.log(`   ${path} answered ${res.status}`);
    }
  });

  await step("Coere's install ping is stored, and /connect with the id leads to sign up", async () => {
    const ping = await sp.request.post(`${base}/api/v1/install`, { data: { installId: install, version: "4.0.3", lang: "es-ES", reason: "install" } });
    assert.equal(ping.status(), 204);
    assert.deepEqual((await sql("select first_seen, version, lang from public.growth_installs where install_id = $1", [install]))[0], { first_seen: "install", version: "4.0.3", lang: "es-es" });
    // A redirect can be cut short when next dev reloads a page it just compiled; the address still ends on sign up.
    await sp.goto(`${base}/connect?ext=${EXT}&state=${"Q".repeat(21)}w&challenge=${"c".repeat(42)}Q&v=4.0.3&i=${install}`).catch(() => {});
    await sp.waitForURL(/\/sign-up\?next=/, { timeout: 60_000 });
    await sp.getByRole("heading", { name: "Create your account" }).waitFor();
    await sp.getByText("Your invite to Coere Premium is ready.").waitFor();
  });

  await step("Sam makes his account with the email code", async () => {
    await sp.locator("#username").fill(SAM.username);
    await sp.locator("#email").fill(SAM.email);
    await sp.locator("#password").fill(SAM.password);
    await sp.locator("#confirm").fill(SAM.password);
    const since = Date.now();
    await sp.getByRole("button", { name: "Continue" }).click();
    await sp.locator("#code").waitFor({ timeout: 60_000 });
    const code = await codeFor(sinkDir, SAM.email, since);
    // A wrong code first, pasted with a dash: the six boxes send it themselves, it is refused, and the boxes clear with the focus back on the first.
    const wrong = `${(Number(code[0]) + 1) % 10}${code.slice(1)}`;
    await sp.evaluate((text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      document.getElementById("code").dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, `${wrong.slice(0, 3)}-${wrong.slice(3)}`);
    await sp.getByText("That code is wrong. Check the email and try again.").waitFor({ timeout: 60_000 });
    assert.equal(await sp.locator('input[type="hidden"][name="code"]').inputValue(), "", "a refused code clears the boxes");
    assert.equal(await sp.evaluate(() => document.activeElement?.id), "code", "and focuses the first box");
    // The right code typed digit by digit: the sixth sends the form, with no press of Create account.
    await typeCode(sp, code);
    await sp.waitForURL(/\/connect\?/, { timeout: 60_000 });
    await sp.getByRole("heading", { name: "Connect Coere to your account" }).waitFor();
  });

  let samId = "";
  await step("the invite gave Coere Premium for 3 months with a $25 ceiling, and the referral is recorded", async () => {
    const [p] = await sql("select id, plan_id from public.profiles where username = $1", [SAM.username]);
    samId = p.id;
    assert.equal(p.plan_id, "premium");
    const [g] = await sql("select source, abs(extract(epoch from ends_at - (now() + interval '3 months'))) < 120 as three_months, ceiling_micros from public.growth_plan_grants where user_id = $1 and ended_at is null", [samId]);
    assert.deepEqual([g.source, g.three_months, Number(g.ceiling_micros)], ["invite", true, 25_000_000]);
    assert.equal(Number(await rest("POST", "/rest/v1/rpc/account_ceiling_micros", { p_user: samId })), 25_000_000);
    const [s] = await sql("select source, install_id from public.growth_signups where user_id = $1", [samId]);
    assert.deepEqual(s, { source: "invite", install_id: install });
    assert.equal((await sql("select user_id from public.growth_installs where install_id = $1", [install]))[0].user_id, samId);
    // Maya and Sam both reach this dev server from one machine, so the referral is held as the same network.
    const [r] = await sql("select status, block_reason from public.growth_referrals where referred_user_id = $1", [samId]);
    assert.deepEqual(r, { status: "blocked", block_reason: "same_network" });
    assert.equal((await sam.cookies()).some((c) => c.name === "coere_growth" && c.value), false, "the growth cookie is cleared");
    await openTo(sp, `${base}/account`, (p) => p.getByText("Coere Premium, free until"));
  });

  await step("the invite reads Joined on Custom, and its details name Sam", async () => {
    const row = (p) => p.locator('[data-invite-row="Joined"]').filter({ hasText: "Sam" });
    await openTo(ap, `${base}/admin/custom`, row);
    await row(ap).getByRole("button", { expanded: false }).first().click();
    await ap.getByRole("link", { name: SAM.username }).waitFor();
  });

  // Void and Restore wait in the referral row's "..." menu.
  const referralAction = async (item) => {
    await ap.getByRole("button", { name: `Referral of ${SAM.username}: actions` }).click({ timeout: 10_000 });
    await ap.getByRole("menuitem", { name: item, exact: true }).click({ timeout: 10_000 });
  };

  await step("the operator restores the blocked referral, which then waits to qualify", async () => {
    await openTo(ap, `${base}/admin/growth`, (p) => p.getByRole("cell", { name: SAM.username }));
    await ap.getByText("Same network").waitFor();
    const status = async () => (await sql("select status from public.growth_referrals where referred_user_id = $1", [samId]))[0].status;
    await pressUntil(
      () => referralAction("Restore"),
      async () => (await status()) === "pending",
      () => openTo(ap, `${base}/admin/growth`, (p) => p.getByRole("cell", { name: SAM.username })),
    );
  });

  await step("a device and a finished first build qualify the referral, and Maya gets $5", async () => {
    const token = `coere_dev_${randomBytes(32).toString("base64url")}`;
    // The device a token trade makes (POST /api/v1/auth/token), written as the server writes it.
    await rest("POST", "/rest/v1/devices", { user_id: samId, name: "Chrome on macOS", token_hash: createHash("sha256").update(token).digest("hex"), token_hint: token.slice(-4), extension_id: EXT, extension_version: "4.0.3" });
    assert.equal((await sql("select status from public.growth_referrals where referred_user_id = $1", [samId]))[0].status, "pending", "a device alone waits");
    const res = await fetch(`${base}/api/v1/events`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ events: [{ kind: "memory_built", count: 1 }], measures: [{ kind: "memory_build", runs: 1, ms: 182000, chats: 64, memories: 210, firstBuilds: 1, hist: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0] }] }),
    });
    assert.equal(res.status, 204);
    const [r] = await sql("select status from public.growth_referrals where referred_user_id = $1", [samId]);
    assert.equal(r.status, "rewarded");
    const mayaId = (await sql("select id from public.profiles where username = $1", [MAYA.username]))[0].id;
    assert.deepEqual((await sql("select amount_micros::int as a, reason from public.growth_credit_ledger where user_id = $1", [mayaId])), [{ a: 5_000_000, reason: "referral_reward" }]);
    assert.equal((await sql("select runs::int from public.activity_measure_daily where kind = 'memory_build'"))[0]?.runs, 1, "the build's timing is stored");
  });

  await step("Maya's Refer a friend shows Joined 1, Qualified 1 and $5", async () => {
    if (process.env.GROWTH_DEBUG) {
      const mayaId = (await sql("select id from public.profiles where username = $1", [MAYA.username]))[0].id;
      console.log("   view", JSON.stringify(await rest("POST", "/rest/v1/rpc/growth_account_view", { p_user: mayaId })), JSON.stringify(await sql("select id, referrer_user_id, status from public.growth_referrals")), mayaId);
    }
    await openTo(mp, `${base}/account#refer`, (p) => p.getByText("Credit balance: $5."));
    const figures = await mp.locator("#refer dl dd").allTextContents();
    assert.deepEqual(figures.slice(1), ["1", "1", "$5"]);
  });

  await step("the referral review lists it, and void and restore move the credit", async () => {
    await openTo(ap, `${base}/admin/growth`, (p) => p.getByRole("cell", { name: SAM.username }));
    await ap.getByText(/^Paid /).waitFor({ timeout: 30_000 });
    const mayaId = (await sql("select id from public.profiles where username = $1", [MAYA.username]))[0].id;
    const balance = async () => Number((await sql("select coalesce(sum(amount_micros), 0) as b from public.growth_credit_ledger where user_id = $1", [mayaId]))[0].b);
    const reopen = () => openTo(ap, `${base}/admin/growth`, (p) => p.getByRole("cell", { name: SAM.username }));
    await pressUntil(
      async () => {
        await referralAction("Void");
        await ap.fill("#void-note", "Checking the flow");
        await ap.getByRole("button", { name: "Void", exact: true }).last().click({ timeout: 10_000 });
      },
      async () => (await balance()) === 0,
      reopen,
    );
    assert.equal((await sql("select void_note from public.growth_referrals where referred_user_id = $1", [samId]))[0].void_note, "Checking the flow");
    await reopen();
    await pressUntil(() => referralAction("Restore"), async () => (await balance()) === 5_000_000, reopen);
  });

  // Invite only ----------------------------------------------------------------------------
  const lockRow = async () => (await sql("select value from public.site_settings where key = 'signup.invite_only'"))[0]?.value ?? null;
  await step("the operator turns invite only on from Custom, after a confirmation", async () => {
    await openTo(ap, `${base}/admin/custom`, (p) => p.getByRole("switch", { name: /Invite only/ }));
    await pressUntil(
      async () => {
        await ap.getByRole("switch", { name: /Invite only/ }).click({ timeout: 10_000 });
        await ap.getByText("Turn invite only on?").waitFor({ timeout: 10_000 });
        await ap.getByRole("button", { name: "Turn on", exact: true }).click({ timeout: 10_000 });
      },
      async () => (await lockRow())?.on === true,
      () => openTo(ap, `${base}/admin/custom`, (p) => p.getByRole("switch", { name: /Invite only/ })),
    );
    await ap.getByText(/^On since/).waitFor({ timeout: 30_000 });
  });

  await step("with invite only on, sign up without an invite says so and shows no form", async () => {
    // Each server instance keeps the switch 10 seconds; the instance that saved it knows at once.
    const c = await context({ ip: "198.51.100.81" });
    const p = await c.newPage();
    await openTo(p, `${base}/sign-up?i=${installId()}`, (x) => x.getByRole("heading", { name: "Coere is invite only for now" }));
    await p.getByText("Ask for an invite.", { exact: true }).waitFor();
    assert.equal(await p.locator("#username").count(), 0, "no sign up form");
    if (shots) {
      await noBanner(p);
      await shot(p, "sign-up-invite-only-1440", { full: false });
    }
    // A referral link alone is not enough.
    await p.goto(`${base}${new URL(referral).pathname}`);
    await openTo(p, `${base}/sign-up`, (x) => x.getByRole("heading", { name: "Coere is invite only for now" }));
    // A live invite typed by hand opens the next step: the install gate, which comes after the invite check.
    await p.getByRole("button", { name: "Have an invite code?" }).click();
    await p.locator("#invite").fill(`https://www.coere.ai${links.maya}`);
    await p.getByRole("button", { name: "Use code" }).click();
    await p.getByRole("heading", { name: "Install Coere first" }).waitFor({ timeout: 30_000 });
    await p.goto(`${base}/sign-up?i=${installId()}`);
    await p.getByRole("heading", { name: "Create your account" }).waitFor({ timeout: 60_000 });
    await p.getByText("Your invite to Coere Premium is ready.").waitFor();
    await c.close();
  });

  await step("with invite only on, an existing account keeps using Coere", async () => {
    await openTo(mp, `${base}/account#refer`, (p) => p.getByText("Credit balance: $5."));
  });

  await step("the operator turns invite only off from Launch, and sign up opens again", async () => {
    await openTo(ap, `${base}/admin/launch`, (p) => p.getByRole("switch", { name: /Invite only/ }));
    await pressUntil(
      async () => {
        await ap.getByRole("switch", { name: /Invite only/ }).click({ timeout: 10_000 });
        await ap.getByRole("button", { name: "Turn off", exact: true }).click({ timeout: 10_000 });
      },
      async () => (await lockRow())?.on === false,
      () => openTo(ap, `${base}/admin/launch`, (p) => p.getByRole("switch", { name: /Invite only/ })),
    );
    const c = await context({ ip: "198.51.100.82" });
    const p = await c.newPage();
    await openTo(p, `${base}/sign-up`, (x) => x.getByRole("heading", { name: "Install Coere first" }));
    await c.close();
  });

  await step("the goodbye page records the removal and its reason", async () => {
    await sp.goto(`${base}/goodbye?i=${install}`);
    await sp.getByRole("heading", { name: "Thanks for trying Coere" }).waitFor();
    assert.ok((await sql("select uninstalled_at from public.growth_installs where install_id = $1", [install]))[0].uninstalled_at);
    await sp.getByLabel("It slowed my browser").check();
    await sp.fill("#note", "It felt heavy during a big build.");
    await sp.getByRole("button", { name: "Send" }).click();
    await sp.getByText("Thank you. We read every answer.").waitFor({ timeout: 30_000 });
    assert.deepEqual((await sql("select uninstall_reason, uninstall_note from public.growth_installs where install_id = $1", [install]))[0], { uninstall_reason: "slow", uninstall_note: "It felt heavy during a big build." });
  });

  // The pictures ------------------------------------------------------------------------------
  if (shots) {
    await step("the pictures", async () => {
      // The welcome page in its final state at three sizes, and with reduced motion.
      for (const [width, height, tag] of [[1440, 900, "1440x900"], [1280, 720, "1280x720"], [390, 844, "390x844"]]) {
        const c = await context({ width, height });
        const p = await c.newPage();
        await p.goto(`${base}${links.maya}`);
        await p.getByRole("heading", { name: "Welcome Maya!" }).waitFor();
        await noBanner(p);
        await p.locator('[data-invite-stage][data-phase="final"]').waitFor({ timeout: 60_000 });
        await p.waitForTimeout(2500);
        await hideCodes(p);
        await shot(p, `welcome-${tag}`, { full: false });
        await c.close();
      }
      const still = await browser.newContext({ userAgent: CHROME_UA, viewport: { width: 1440, height: 900 }, colorScheme: "dark", reducedMotion: "reduce" });
      const sp2 = await still.newPage();
      await sp2.goto(`${base}${links.maya}`);
      await noBanner(sp2);
      await sp2.waitForTimeout(2500);
      await shot(sp2, "welcome-reduced-motion-1440x900", { full: false });
      await still.close();

      for (const width of [1440, 390]) {
        const tag = width === 1440 ? "1440" : "390";
        const c = await context({ width });
        const p = await c.newPage();
        await p.goto(`${base}/goodbye?i=${installId()}`);
        await p.getByRole("heading", { name: "Thanks for trying Coere" }).waitFor();
        await p.getByLabel("I use something else").check();
        await shot(p, `goodbye-${tag}`);
        await p.goto(`${base}/sign-up`);
        await p.getByRole("heading", { name: "Install Coere first" }).waitFor();
        await shot(p, `sign-up-gate-${tag}`);
        await c.close();

        await mp.setViewportSize({ width, height: width < 600 ? 844 : 900 });
        await openTo(mp, `${base}/account#refer`, (p) => p.getByText("Credit balance: $5."));
        await noBanner(mp);
        await hideCodes(mp);
        const refer = mp.locator("#refer");
        await refer.scrollIntoViewIfNeeded();
        await mp.waitForTimeout(300);
        await refer.screenshot({ path: join(shots, `account-refer-${tag}.png`) });
        console.log(`   picture account-refer-${tag}.png`);

        await ap.setViewportSize({ width, height: width < 600 ? 844 : 900 });
        await openTo(ap, `${base}/admin/custom`, (p) => p.locator('[data-invite-row="Joined"]'));
        await shot(ap, `custom-${tag}`);
      }
    });
  }

  console.log(`${results.length} steps passed`);
} catch (error) {
  console.error(`FAIL ${error.stack ?? error.message}`);
  if ((process.env.SHOTS_VERBOSE || process.env.GROWTH_DEBUG) && next) console.error(next.log().slice(-6000));
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  await next?.stop();
  await fake.close();
  rmSync(sinkDir, { recursive: true, force: true });
}
