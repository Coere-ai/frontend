// The cookie choice on the real site, served by `next dev`, at 1440 and 390
// wide. It checks that nothing optional runs before a choice, that Accept all
// counts from the next page view and keeps a returning visitor's old id, that
// the dashboard's framed page previews show no banner, that Reject all
// holds after a reload, that Cookie settings in the footer turns site
// statistics on for the next page view and off again at once, that Global
// Privacy Control means no banner and no beacon, that Book a demo loads
// nothing from Cal.com until Load Cal.com, and that /ja asks in Japanese. It
// runs axe and the keyboard on the banner and the settings, and takes the
// consent pictures.
//
//   node scripts/e2e/consent.mjs [--port 3230] [--shots <dir>] [--coere-v2 ../coere-v2]
//
// Cal.com is never reached: its requests are answered here with an empty
// script, so the run only proves when the page asks for it.

import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startNext } from "../screenshots/lib/next.mjs";
import { loadPlaywright } from "../screenshots/lib/playwright.mjs";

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
const port = Number(a.port ?? 3230);
const shots = a.shots ? resolve(a.shots) : null;
const coereV2 = resolve(a["coere-v2"] ?? process.env.COERE_V2 ?? join(ROOT, "../coere-v2"));
const playwright = loadPlaywright(coereV2);
const axeSource = readFileSync(createRequire(join(ROOT, "package.json")).resolve("axe-core/axe.min.js"), "utf8");
if (shots) mkdirSync(shots, { recursive: true });

const BANNER = 'section[aria-labelledby]:has(button:text-is("Reject all"))';
const results = [];
const step = async (name, fn) => {
  const started = Date.now();
  await fn();
  results.push(name);
  console.log(`ok ${results.length} ${name} (${Date.now() - started} ms)`);
};

/** A context that records every beacon and every request that leaves the site. */
async function visit(browser, base, { width, gpc = false, scheme = "dark" } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: width < 600 ? 844 : 900 },
    colorScheme: scheme,
    ...(width < 600 ? { isMobile: true, hasTouch: true } : {}),
    ...(gpc ? { extraHTTPHeaders: { "Sec-GPC": "1" } } : {}),
  });
  if (gpc) await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true, configurable: true }));
  const seen = { beacons: [], outside: [] };
  const origin = new URL(base).origin;
  await context.route(/^https:\/\/app\.cal\.com\//, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: "/* answered by the run */" }));
  context.on("request", (req) => {
    const url = new URL(req.url());
    if (url.origin === origin && url.pathname === "/api/site/track") seen.beacons.push(req.postData() ?? "");
    else if (url.origin !== origin && /^https?:$/.test(url.protocol)) seen.outside.push(url.host);
  });
  const page = await context.newPage();
  return { context, page, seen };
}

async function open(page, base, path) {
  await page.goto(`${base}${path}`, { waitUntil: "load" });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
}

async function axe(page, selector) {
  await page.evaluate(axeSource);
  const found = await page.evaluate(
    async (sel) => (await window.axe.run(sel, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
    selector,
  );
  // Each landmark rule asks for the whole page, which a part checked alone cannot meet.
  assert.deepEqual(found.filter((v) => !/^region:/.test(v)), [], `axe on ${selector}`);
}

const storageKeys = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k === "site.vid" || k === "coere_vid"));
const consentCookie = async (context) => (await context.cookies()).find((c) => c.name === "coere_consent");
const shot = async (page, name, opts = {}) => {
  if (shots) await page.screenshot({ path: join(shots, `${name}.png`), ...opts });
};

const next = await startNext({ port, env: { NODE_ENV: "development" } });
const browser = await playwright.chromium.launch();
try {
  const base = next.url;
  // Warm the pages the run opens, so no step waits on a first compile.
  for (const path of ["/", "/pricing", "/privacy", "/ja", "/about", "/products/solutions"]) await fetch(`${base}${path}`).catch(() => {});

  for (const width of [1440, 390]) {
    await step(`${width}: a fresh visit shows the banner with three equal buttons and runs nothing optional`, async () => {
      const { context, page, seen } = await visit(browser, base, { width });
      // The id an earlier visit left, before the banner existed. Seeded once per tab.
      await context.addInitScript(() => {
        if (location.protocol.startsWith("http") && !sessionStorage.getItem("run.seeded")) {
          localStorage.setItem("coere_vid", "0f8fad5b-d9cb-469f-a165-70867728950e");
          sessionStorage.setItem("run.seeded", "1");
        }
      });
      await open(page, base, "/");
      const banner = page.locator(BANNER);
      await banner.waitFor({ timeout: 30_000 });
      const sizes = [];
      for (const name of ["Accept all", "Reject all", "Choose"]) {
        const box = await banner.getByRole("button", { name, exact: true }).boundingBox();
        sizes.push([Math.round(box.width), Math.round(box.height)]);
      }
      assert.ok(sizes.every(([w, h]) => Math.abs(w - sizes[0][0]) <= 1 && h === sizes[0][1]), `equal buttons ${JSON.stringify(sizes)}`);
      // Fixed at the foot of the screen, inside it, so it moves nothing on the page.
      const place = await banner.evaluate((el) => ({ position: getComputedStyle(el).position, rect: el.getBoundingClientRect().toJSON(), vw: innerWidth, vh: innerHeight }));
      assert.equal(place.position, "fixed");
      assert.ok(place.rect.left >= 0 && place.rect.right <= place.vw && place.rect.bottom <= place.vh && place.rect.bottom > place.vh - 40, `banner inside the screen ${JSON.stringify(place)}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll");
      await page.waitForTimeout(4000);
      assert.deepEqual(seen.beacons, [], "no beacon before a choice");
      assert.deepEqual(seen.outside, [], "no other host before a choice");
      assert.deepEqual(await storageKeys(page), ["coere_vid"], "no visitor id before a choice, and the old one is left alone until there is one");
      await axe(page, "#coere-consent");
      // The banner is first in the page, so the first Tab reaches it.
      await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
      await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Accept all");
      await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Reject all");
      await shot(page, `consent-banner-${width}-dark`);
      await context.close();
    });

    await step(`${width}: Accept all counts from the next page on, and a returning visitor keeps their id`, async () => {
      const { context, page, seen } = await visit(browser, base, { width });
      const legacy = "0f8fad5b-d9cb-469f-a165-70867728950e";
      await context.addInitScript((id) => {
        if (location.protocol.startsWith("http") && !sessionStorage.getItem("run.seeded")) {
          localStorage.setItem("coere_vid", id);
          sessionStorage.setItem("run.seeded", "1");
        }
      }, legacy);
      await open(page, base, "/pricing");
      await page.locator(BANNER).getByRole("button", { name: "Accept all" }).click();
      await page.locator(BANNER).waitFor({ state: "detached" });
      // Read, scroll and click on the page where Accept was pressed, then leave
      // it with a full load, which flushes its reading time on pagehide.
      await page.mouse.wheel(0, 600);
      await page.locator("main").first().click({ position: { x: 5, y: 5 } }).catch(() => {});
      await page.waitForTimeout(2000);
      assert.deepEqual(seen.beacons, [], "nothing from the page where Accept was pressed");
      await open(page, base, "/about");
      await page.waitForTimeout(2000);
      const beacons = seen.beacons.map((b) => JSON.parse(b));
      assert.ok(beacons.length > 0 && beacons[0].type === "view", `the next page view comes first ${JSON.stringify(beacons.map((b) => b.type))}`);
      assert.deepEqual([...new Set(beacons.map((b) => b.visitorId))], [legacy], "every beacon carries the returning visitor's id");
      const views = new Set(beacons.filter((b) => b.type === "view").map((b) => b.sessionId));
      assert.ok(beacons.every((b) => views.has(b.sessionId)), "no beacon for a page whose view was not counted");
      assert.deepEqual(await storageKeys(page), ["site.vid"]);
      await context.close();
    });

    await step(`${width}: no banner inside the dashboard's page previews`, async () => {
      const { context, page, seen } = await visit(browser, base, { width });
      await open(page, base, "/");
      await page.locator(BANNER).waitFor({ timeout: 30_000 });
      // The statistics dashboard frames live pages at ?preview=1 (src/stats/sections/section-preview.tsx).
      await page.evaluate(() => {
        const frame = document.createElement("iframe");
        frame.name = "preview";
        frame.src = "/pricing?preview=1";
        frame.style.cssText = "width:460px;height:700px";
        document.body.append(frame);
      });
      const frame = await (await page.waitForSelector('iframe[name="preview"]')).contentFrame();
      assert.ok(frame, "the preview frame");
      await frame.waitForLoadState("load");
      await frame.locator("footer").first().waitFor({ state: "attached", timeout: 30_000 });
      await page.waitForTimeout(3000);
      assert.equal(await frame.locator(BANNER).count(), 0, "no banner in the frame");
      assert.equal(await page.locator(BANNER).count(), 1, "the page itself still asks");
      assert.deepEqual(seen.beacons, []);
      await context.close();
    });

    await step(`${width}: Reject all holds after a reload and keeps the beacon off`, async () => {
      const { context, page, seen } = await visit(browser, base, { width });
      await open(page, base, "/pricing");
      await page.locator(BANNER).getByRole("button", { name: "Reject all" }).click();
      await page.locator(BANNER).waitFor({ state: "detached" });
      assert.match((await consentCookie(context)).value, /^1\.0\.0\.\d+$/);
      await page.reload({ waitUntil: "load" });
      await page.waitForTimeout(4000);
      assert.equal(await page.locator(BANNER).count(), 0, "no banner after a reload");
      await open(page, base, "/about");
      await page.waitForTimeout(2000);
      assert.deepEqual(seen.beacons, []);
      assert.deepEqual(await storageKeys(page), []);
      await context.close();
    });

    await step(`${width}: Cookie settings in the footer turns statistics on for the next page and off at once`, async () => {
      const { context, page, seen } = await visit(browser, base, { width });
      await open(page, base, "/pricing");
      await page.locator(BANNER).getByRole("button", { name: "Choose" }).click();
      const dialog = page.getByRole("dialog", { name: "Cookie settings" });
      await dialog.waitFor();
      for (const name of ["Site statistics", "Booking calendar"]) assert.equal(await dialog.getByRole("switch", { name }).getAttribute("aria-checked"), "false", `${name} starts off`);
      await page.keyboard.press("Escape");
      // Closing is not a choice.
      await page.locator(BANNER).waitFor();
      assert.equal(await consentCookie(context), undefined);
      await page.locator(BANNER).getByRole("button", { name: "Reject all" }).click();
      await page.locator("footer").getByRole("button", { name: "Cookie settings" }).click();
      await dialog.waitFor();
      await axe(page, "dialog[open]");
      await shot(page, `consent-settings-${width}-dark`);
      const stats = dialog.getByRole("switch", { name: "Site statistics" });
      await stats.focus();
      await page.keyboard.press("Space");
      assert.equal(await stats.getAttribute("aria-checked"), "true");
      await dialog.getByRole("button", { name: "Save choices" }).click();
      await dialog.waitFor({ state: "hidden" });
      assert.match((await consentCookie(context)).value, /^1\.1\.0\.\d+$/);
      await open(page, base, "/about");
      await page.waitForTimeout(2000);
      assert.ok(seen.beacons.some((b) => b.includes('"type":"view"')), "the next page view is sent");
      assert.deepEqual(await storageKeys(page), ["site.vid"]);
      // Withdraw: the id goes at once.
      await page.locator("footer").getByRole("button", { name: "Cookie settings" }).click();
      await dialog.getByRole("switch", { name: "Site statistics" }).click();
      await dialog.getByRole("button", { name: "Save choices" }).click();
      assert.deepEqual(await storageKeys(page), []);
      const before = seen.beacons.length;
      await open(page, base, "/pricing");
      await page.waitForTimeout(2000);
      assert.equal(seen.beacons.length, before, "nothing after withdrawing");
      await context.close();
    });

    await step(`${width}: Global Privacy Control shows no banner and sends nothing`, async () => {
      const { context, page, seen } = await visit(browser, base, { width, gpc: true });
      await open(page, base, "/");
      await page.waitForTimeout(4000);
      assert.equal(await page.locator(BANNER).count(), 0);
      assert.deepEqual(seen.beacons, []);
      assert.deepEqual(await storageKeys(page), []);
      await page.locator("footer").getByRole("button", { name: "Cookie settings" }).click();
      const dialog = page.getByRole("dialog", { name: "Cookie settings" });
      await dialog.waitFor();
      await dialog.getByText("Your browser sends Global Privacy Control").waitFor();
      assert.equal(await dialog.getByRole("switch", { name: "Site statistics" }).isDisabled(), true);
      await context.close();
    });

    await step(`${width}: Book a demo loads nothing from Cal.com until Load Cal.com`, async () => {
      const { context, page, seen } = await visit(browser, base, { width });
      await open(page, base, "/products/solutions");
      await page.locator(BANNER).getByRole("button", { name: "Reject all" }).click();
      const link = page.locator('a[href^="https://cal.com/"]').first();
      await link.scrollIntoViewIfNeeded();
      await link.click();
      const dialog = page.getByRole("dialog", { name: "Book a demo" });
      await dialog.getByText("The calendar comes from Cal.com").waitFor();
      await page.waitForTimeout(2000);
      assert.deepEqual(seen.outside.filter((h) => h.endsWith("cal.com")), [], "nothing from Cal.com before the press");
      await dialog.getByRole("button", { name: "Load Cal.com" }).click();
      await page.waitForTimeout(1500);
      assert.ok(seen.outside.includes("app.cal.com"), "Load Cal.com asks for the calendar");
      assert.match((await consentCookie(context)).value, /^1\.0\.1\.\d+$/);
      await context.close();
    });

    await step(`${width}: /ja asks in Japanese`, async () => {
      const { context, page } = await visit(browser, base, { width });
      await open(page, base, "/ja");
      await page.getByRole("button", { name: "すべて拒否" }).waitFor({ timeout: 30_000 });
      await page.getByText("Cookieの選択").first().waitFor();
      await context.close();
    });

    if (shots) {
      await step(`${width}: pictures in light and dark`, async () => {
        for (const scheme of ["light", "dark"]) {
          const { context, page } = await visit(browser, base, { width, scheme });
          await open(page, base, "/");
          await page.locator(BANNER).waitFor();
          await page.waitForTimeout(1500);
          await shot(page, `consent-banner-${width}-${scheme}`);
          await page.locator(BANNER).getByRole("button", { name: "Choose" }).click();
          await page.getByRole("dialog", { name: "Cookie settings" }).waitFor();
          await page.waitForTimeout(600);
          await shot(page, `consent-settings-${width}-${scheme}`);
          await page.keyboard.press("Escape");
          await page.locator(BANNER).getByRole("button", { name: "Reject all" }).click();
          await open(page, base, "/privacy#cookies");
          await page.locator("#cookies").scrollIntoViewIfNeeded();
          await page.waitForTimeout(800);
          await shot(page, `consent-cookie-list-${width}-${scheme}`);
          await context.close();
        }
      });
    }
  }
  console.log(`${results.length} steps passed`);
} catch (error) {
  console.error(error);
  console.error(next.log().slice(-3000));
  process.exitCode = 1;
} finally {
  await browser.close();
  await next.stop();
}
