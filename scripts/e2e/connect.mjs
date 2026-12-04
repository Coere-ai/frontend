// The connect page end to end on the real site, served by `next dev`,
// against the screenshot tool's stand in for Supabase and its made up world
// (scripts/screenshots). A stand in for Coere's bridge answers the page the
// way the v4 extension does (its background/account/bridge.ts and
// connect.ts): `coere.hello` with the account it uses, and `coere.connect`
// checked against its one pending request, state first, then the code,
// which it trades at POST /api/v1/auth/token with its verifier as the
// extension would. It walks every way through docs/accounts.md section 4:
// Coere's own waiting request connects with no press, a reload never
// connects twice, a link Coere did not open keeps the button and makes no
// code, Coere on another account keeps the button, a sign in on the way
// connects even then, and Coere that does not answer gets a clear line and
// the button. A signed out visit lands on sign up, with Sign in a link
// away. With --shots it takes the connected state and the button at 1440
// and 390 wide. No code or token is printed.
//
//   NODE_PATH=$(npm root -g) node scripts/e2e/connect.mjs [--port 3250] [--shots <dir>]

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { PUBLISHABLE_KEY, SECRET_KEY, startFakeSupabase } from "../screenshots/fake-supabase/server.mjs";
import { passSignInCode } from "../screenshots/lib/email-code.mjs";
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
const port = Number(a.port ?? 3250);
const shots = a.shots ? resolve(a.shots) : null;
const playwright = loadPlaywright(resolve(process.env.COERE_V2 ?? join(ROOT, "../coere-v2")));
if (shots) mkdirSync(shots, { recursive: true });

const EXT = "kfpnhnhmcmhdhlbkdmlnoeiogdgnfoap";
const CHROME_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const CODE = /^coere_code_[A-Za-z0-9_-]{43}$/;
const b64url = (buf) => buf.toString("base64url");

const results = [];
const step = async (name, fn) => {
  // CONNECT_STEP=<words> runs only the steps whose name holds them, after the sign in every step needs.
  if (process.env.CONNECT_STEP && results.length > 0 && !name.includes(process.env.CONNECT_STEP)) return;
  const started = Date.now();
  await fn();
  results.push(name);
  console.log(`ok ${results.length} ${name} (${Date.now() - started} ms)`);
};

/** A new connect request as Coere makes one: state, verifier and the challenge for the address. */
function request() {
  const verifier = b64url(randomBytes(32));
  return { state: b64url(randomBytes(16)), verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
}

/** A fresh install id, a UUIDv7 made now. */
function installId() {
  const hex = Date.now().toString(16).padStart(12, "0");
  const r = randomBytes(10).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7${r.slice(0, 3)}-${"89ab"[parseInt(r[3], 16) % 4]}${r.slice(4, 7)}-${r.slice(7, 19)}`;
}

/**
 * The stand in for Coere in one browser. `mode` is "answer", or "silent"
 * (it never answers), or "hold" (it takes a real code and never answers,
 * as a worker cut off mid trade). `codes` counts the real codes it was handed.
 */
function fakeCoere(base) {
  const coere = { pending: null, userId: null, mode: "answer", codes: 0, trades: 0, probes: 0 };
  coere.answer = async (id, msg) => {
    if (coere.mode === "silent" || id !== EXT) return { __silent: true };
    if (msg?.type === "coere.hello") return { ok: true, version: "4.0.3", build: 4, signedIn: coere.userId !== null, userId: coere.userId, installId: null };
    if (msg?.type !== "coere.connect") return { ok: false, reason: "unknown" };
    if (msg.code) coere.codes++;
    else coere.probes++;
    if (coere.mode === "hold" && msg.code) return { __silent: true };
    if (!coere.pending || msg.state !== coere.pending.state) return { ok: false, reason: "state" };
    if (typeof msg.code !== "string" || !CODE.test(msg.code)) return { ok: false, reason: "exchange" };
    const res = await fetch(`${base}/api/v1/auth/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: msg.code, verifier: coere.pending.verifier, extensionId: EXT, extensionVersion: "4.0.3", name: "Chrome on macOS" }),
    });
    if (!res.ok) return { ok: false, reason: "exchange" };
    const got = await res.json();
    coere.trades++;
    coere.userId = got.user.id;
    coere.pending = null;
    return { ok: true };
  };
  return coere;
}

/** Gives every page of `context` a chrome.runtime that reaches `coere`, as the bridge gives coere.ai pages. */
async function withCoere(context, coere) {
  await context.exposeFunction("__coereBridge", (id, msg) => coere.answer(id, msg));
  await context.addInitScript(() => {
    const runtime = {
      lastError: undefined,
      sendMessage(id, msg, callback) {
        window.__coereBridge(id, msg).then((answer) => {
          if (!answer?.__silent) callback(answer);
        });
      },
    };
    window.chrome = { ...(window.chrome ?? {}), runtime };
  });
}

const connectUrl = (base, r, extra = "") => `${base}/connect?ext=${EXT}&state=${r.state}&challenge=${r.challenge}&v=4.0.3${extra}`;

async function noBanner(page) {
  const reject = page.getByRole("button", { name: "Reject all" });
  if (await reject.waitFor({ timeout: 6_000 }).then(() => true, () => false)) await reject.click();
}

const fake = await startFakeSupabase();
const sql = (text, params = []) => fake.db.query(text, params).then((r) => r.rows);
const sinkDir = mkdtempSync(join(tmpdir(), "coere-connect-mail-"));
let next;
let browser;
try {
  await seed(fake, Date.now());
  next = await startNext({
    port,
    env: {
      SUPABASE_URL: fake.url,
      NODE_EXTRA_CA_CERTS: fake.tls.certPath,
      SUPABASE_SECRET_KEY: SECRET_KEY,
      SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
      SECURITY_SALT: randomBytes(24).toString("hex"),
      EMAIL_SINK_DIR: sinkDir,
      COERE_SCREENSHOTS: "1",
    },
  });
  const base = next.url;
  const [{ id: mayaId }] = await sql("select id from public.profiles where username = $1", [MAYA.username]);
  const devices = async () => Number((await sql("select count(*)::int as n from public.devices where user_id = $1", [mayaId]))[0].n);
  browser = await playwright.chromium.launch();
  const newContext = (width = 1440) =>
    browser.newContext({ userAgent: CHROME_UA, viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: "dark", ...(width < 600 ? { isMobile: true, hasTouch: true } : {}) });

  // Maya signs in once; each later browser starts from her cookies, with a stand in Coere of its own.
  const first = await newContext();
  const fp = await first.newPage();
  // Sign in sends one code a minute to an email; a second sign in for Maya waits out the first one's minute.
  let codeAt = 0;
  await step("Maya signs in, and next dev has the connect page compiled", async () => {
    await fp.goto(`${base}/sign-in`);
    await fp.getByLabel("Username or email").fill(MAYA.username);
    await fp.getByLabel("Password", { exact: true }).fill(MAYA.password);
    const since = Date.now();
    codeAt = since;
    await fp.getByRole("button", { name: "Sign in", exact: true }).click();
    await passSignInCode(fp, { sinkDir, email: MAYA.email, since });
    await fp.goto(connectUrl(base, request()));
    await fp.getByRole("button", { name: "Connect Coere" }).waitFor({ timeout: 90_000 });
    await fp.waitForTimeout(3000);
  });
  const signedIn = await first.storageState();
  const mayaBrowser = async (width) => {
    const context = await browser.newContext({ storageState: signedIn, userAgent: CHROME_UA, viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme: "dark", ...(width < 600 ? { isMobile: true, hasTouch: true } : {}) });
    const coere = fakeCoere(base);
    await withCoere(context, coere);
    return { context, coere, page: await context.newPage() };
  };

  await step("no bridge in this browser: the button and the warning, no error", async () => {
    await fp.goto(connectUrl(base, request()));
    await fp.getByRole("button", { name: "Connect Coere" }).waitFor();
    await fp.getByText("Only connect if you opened this page from Coere.").waitFor();
    assert.equal(await fp.getByText("did not answer").count(), 0);
  });

  const m = await mayaBrowser(1440);
  const r1 = request();
  await step("Coere's own waiting request connects with no press, and the code trades", async () => {
    m.coere.pending = r1;
    const before = await devices();
    await m.page.goto(connectUrl(base, r1));
    await m.page.getByRole("heading", { name: "Coere is connected" }).waitFor({ timeout: 30_000 });
    await m.page.getByText("Your setup opens in Coere.").waitFor();
    assert.deepEqual([m.coere.codes, m.coere.trades, m.coere.userId], [1, 1, mayaId]);
    assert.equal(await devices(), before + 1);
    assert.equal(await m.page.getByRole("button", { name: "Use another account" }).count(), 1);
  });

  await step("a reload makes no second code: Coere already uses this account", async () => {
    await m.page.reload();
    await m.page.getByText("Coere in this browser already uses this account.").waitFor({ timeout: 30_000 });
    assert.deepEqual([m.coere.codes, m.coere.trades], [1, 1]);
  });

  await step("a reload while the first try is still out waits for the press", async () => {
    const r = request();
    m.coere.pending = r;
    m.coere.userId = null;
    m.coere.mode = "hold";
    const codes = m.coere.codes;
    await m.page.goto(connectUrl(base, r));
    await m.page.getByRole("button", { name: "Connecting" }).waitFor({ timeout: 30_000 });
    for (let i = 0; i < 40 && m.coere.codes === codes; i++) await m.page.waitForTimeout(250);
    assert.equal(m.coere.codes, codes + 1, "the first try handed over one code");
    m.coere.mode = "answer";
    await m.page.reload();
    await m.page.getByRole("button", { name: "Connect Coere" }).waitFor({ timeout: 30_000 });
    await m.page.waitForTimeout(1500);
    assert.equal(m.coere.codes, codes + 1, "the reload made no code");
    await m.page.getByRole("button", { name: "Connect Coere" }).click();
    await m.page.getByRole("heading", { name: "Coere is connected" }).waitFor({ timeout: 30_000 });
    assert.equal(m.coere.codes, codes + 2);
  });

  await step("a link Coere did not open keeps the button and the warning, and makes no code", async () => {
    const o = await mayaBrowser(1440);
    o.coere.pending = request();
    const before = await sql("select count(*)::int as n from public.device_codes");
    await o.page.goto(connectUrl(base, request()));
    await o.page.getByRole("button", { name: "Connect Coere" }).waitFor({ timeout: 30_000 });
    await o.page.getByText("Only connect if you opened this page from Coere.").waitFor();
    await o.page.waitForTimeout(1500);
    assert.equal(o.coere.codes, 0);
    assert.deepEqual(await sql("select count(*)::int as n from public.device_codes"), before);
    await o.context.close();
  });

  await step("Coere on another account keeps the button until the press", async () => {
    const o = await mayaBrowser(1440);
    const r = request();
    o.coere.pending = r;
    o.coere.userId = "0d9c7e41-2f1b-4c55-9a3e-6c1f2a8e0b7d";
    await o.page.goto(connectUrl(base, r));
    await o.page.getByText("Coere in this browser uses another account now.").waitFor({ timeout: 30_000 });
    await o.page.waitForTimeout(1000);
    assert.equal(o.coere.codes, 0);
    await o.page.getByRole("button", { name: "Connect Coere" }).click();
    await o.page.getByRole("heading", { name: "Coere is connected" }).waitFor({ timeout: 30_000 });
    assert.deepEqual([o.coere.codes, o.coere.userId], [1, mayaId]);
    await o.context.close();
  });

  await step("Coere that does not answer gets a clear line within seconds, and the button", async () => {
    const o = await mayaBrowser(1440);
    o.coere.mode = "silent";
    const r = request();
    o.coere.pending = r;
    const started = Date.now();
    await o.page.goto(connectUrl(base, r));
    await o.page.getByText("Coere did not answer in time.").waitFor({ timeout: 15_000 });
    assert.ok(Date.now() - started < 12_000);
    await o.page.getByRole("button", { name: "Connect Coere" }).waitFor();
    assert.equal(o.coere.codes, 0);
    await o.context.close();
  });

  await step("signed out, /connect lands on sign up, with and without an install id", async () => {
    const context = await newContext();
    const page = await context.newPage();
    for (const extra of [`&i=${installId()}`, ""]) {
      await page.goto(connectUrl(base, request(), extra));
      await page.waitForURL(/\/sign-up\?next=%2Fconnect/, { timeout: 30_000 });
      await page.getByText("Already have an account?").waitFor({ timeout: 30_000 });
      assert.match(await page.getByRole("link", { name: "Sign in" }).last().getAttribute("href"), /^\/sign-in\?next=%2Fconnect%3F/);
    }
    await context.close();
  });

  await step("signing in on the way connects with no press, even while Coere names another account", async () => {
    const context = await newContext();
    const coere = fakeCoere(base);
    await withCoere(context, coere);
    const page = await context.newPage();
    if (process.env.CONNECT_DEBUG) {
      page.on("framenavigated", (f) => f === page.mainFrame() && console.log("   navigated", f.url().slice(0, 60)));
      page.on("response", (res) => res.request().method() === "POST" && console.log("   POST", res.url().slice(0, 60), res.status(), (res.headers()["set-cookie"] ?? "").split("\n").map((c) => c.split("=")[0])));
    }
    const r = request();
    coere.pending = r;
    coere.userId = "0d9c7e41-2f1b-4c55-9a3e-6c1f2a8e0b7d";
    await page.goto(connectUrl(base, r, `&i=${installId()}`));
    await page.waitForURL(/\/sign-up\?/, { timeout: 30_000 });
    await page.getByRole("link", { name: "Sign in" }).last().click();
    await page.waitForURL(/\/sign-in\?next=/, { timeout: 30_000 });
    await page.getByLabel("Username or email").fill(MAYA.username);
    await page.getByLabel("Password", { exact: true }).fill(MAYA.password);
    await page.waitForTimeout(Math.max(0, codeAt + 65_000 - Date.now()));
    const since = Date.now();
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await passSignInCode(page, { sinkDir, email: MAYA.email, since });
    await page.getByRole("heading", { name: "Coere is connected" }).waitFor({ timeout: 60_000 }).catch(async (error) => {
      console.error("   at", page.url(), JSON.stringify((await page.locator("main").innerText().catch(() => "")).slice(0, 800)), (await context.cookies()).map((c) => c.name));
      throw error;
    });
    assert.deepEqual([coere.codes, coere.trades, coere.userId], [1, 1, mayaId]);
    assert.equal((await context.cookies()).some((c) => c.name === "coere_connect"), false, "the mark is cleared once the code is made");
    await context.close();
  });

  if (shots) {
    await step("pictures: connected with no press, and the button, at 1440 and 390", async () => {
      for (const width of [1440, 390]) {
        const o = await mayaBrowser(width);
        const r = request();
        o.coere.pending = r;
        await o.page.goto(connectUrl(base, r));
        await o.page.getByRole("heading", { name: "Coere is connected" }).waitFor({ timeout: 30_000 });
        await noBanner(o.page);
        await o.page.evaluate(() => document.fonts?.ready);
        await o.page.waitForTimeout(500);
        await o.page.screenshot({ path: join(shots, `connect-auto-${width}.png`) });
        // A link Coere did not open, to a Coere on no account yet: with Coere on hers, the page would say connected.
        o.coere.userId = null;
        await o.page.goto(connectUrl(base, request()));
        await o.page.getByRole("button", { name: "Connect Coere" }).waitFor({ timeout: 30_000 });
        await o.page.waitForTimeout(500);
        await o.page.screenshot({ path: join(shots, `connect-button-${width}.png`) });
        console.log(`   pictures connect-auto-${width}.png, connect-button-${width}.png`);
        await o.context.close();
      }
    });
  }

  console.log(`${results.length} steps passed`);
} catch (error) {
  console.error(`FAIL ${error.stack ?? error.message}`);
  if (process.env.SHOTS_VERBOSE && next) console.error(next.log().slice(-6000));
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  await next?.stop();
  await fake.close();
  rmSync(sinkDir, { recursive: true, force: true });
}
