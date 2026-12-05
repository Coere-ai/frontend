// The admin panel's pictures: signed in with the USER and PASSWORD the run
// was started with, every page at 1440 wide and at 390 (Retention over 90
// days), each checked for a
// page that scrolls sideways and for light words on a light ground (the
// panel is always dark), one account (Maya's) and one
// organization (Fernhill Creative) each with its knowledge graph opened,
// and Security after them, so it lists those two memory views. Then the
// activity pages (Statistics, Users and Maya's page) in light and dark, at
// 1440 and 390 wide, each checked for a page that scrolls sideways, and the
// year graph, the peak times and the Users table checked with axe and from
// the keyboard. Last, the answers the admin's browser gets about a person
// who stopped sharing usage statistics are read in full: they must carry
// none of his feature counts. A problem fails the run.

import { createRequire } from "node:module";

import { STOPPED_SHARING } from "../seed/activity.mjs";

const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

const PAGES = [
  ["statistics", "/admin"],
  ["analytics", "/admin/analytics"],
  ["users", "/admin/users"],
  ["organizations", "/admin/organizations"],
  ["growth", "/admin/growth"],
  ["retention", "/admin/retention"],
  ["interested", "/admin/interested"],
  ["launch", "/admin/launch"],
  ["spending", "/admin/spending"],
  ["limits", "/admin/limits"],
  ["email", "/admin/email"],
  ["database", "/admin/database"],
  ["dev-builds", "/admin/dev?tab=builds"],
];

/**
 * Every element whose own words are light and whose ground, the first
 * painted background behind it, is light too: light words on a white
 * ground, which the dark panel must never have.
 */
async function lightOnLight(page) {
  return page.evaluate(() => {
    const lum = (c) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      if (a < 0.5) return null;
      const f = (v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ground = (el) => {
      for (let e = el; e; e = e.parentElement) {
        const l = lum(getComputedStyle(e).backgroundColor);
        if (l !== null) return l;
      }
      return 0;
    };
    const out = [];
    for (const el of document.querySelectorAll("body *")) {
      if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const text = lum(getComputedStyle(el).color);
      if (text !== null && text > 0.45 && ground(el) > 0.45) out.push(`${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 30)}"`);
    }
    return out.slice(0, 5);
  });
}

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  // Each panel reads its data after the page draws.
  await page.waitForFunction(() => !/Loading/.test(document.body.innerText), null, { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1200);
}

/** Retention is pictured over 90 days, so D30 and the cohort grid have weeks to show; the page opens on 30. */
async function pageRange(page, name) {
  if (name !== "retention") return;
  await page.getByRole("button", { name: "90 days", exact: true }).click();
  await page.waitForTimeout(400);
  await settle(page);
}

export async function shootAdmin(browser, base, shooter, { user, password, mayaId, orgId, scale }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale });
  const page = await context.newPage();
  await shooter.prepare(page);
  await page.goto(`${base}/admin`);
  await shooter.shot(page, "admin", "sign-in");
  await page.fill("#username", user);
  await page.fill("#password", password);
  await page.click("button[type=submit]");
  await page.getByRole("button", { name: "Sign out" }).waitFor({ timeout: 30_000 });

  const problems = [];
  for (const [name, path] of PAGES) {
    await page.goto(`${base}${path}`);
    await settle(page);
    await pageRange(page, name);
    for (const p of await lightOnLight(page)) problems.push(`${name} 1440: light words on a light ground: ${p}`);
    // Users lists every account and Email the newest hundred messages; each picture keeps the first screens of its list.
    const keep = { users: 2600, email: 2100 }[name];
    await shooter.shot(page, "admin", name, { full: true, ...(name === "launch" ? { still: true } : {}), ...(keep ? { clip: { x: 0, y: 0, width: 1440, height: keep } } : {}) });
  }
  // Spending's main chart in its other view: the whole spend of each day.
  await page.goto(`${base}/admin/spending`);
  await settle(page);
  await page.getByRole("button", { name: "All models" }).click();
  await page.waitForTimeout(500);
  await shooter.shot(page, "admin", "spending-all-models", { clip: { x: 0, y: 0, width: 1440, height: 900 } });
  for (const [name, path] of [["user", `/admin/users/${mayaId}`], ["organization", `/admin/organizations/${orgId}`]]) {
    await page.goto(`${base}${path}`);
    await settle(page);
    await shooter.shot(page, "admin", name, { full: true });
    await page.getByRole("button", { name: "Open the knowledge graph" }).click();
    await page.waitForFunction(() => !/Loading the graph/.test(document.body.innerText), null, { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await shooter.shot(page, "admin", `${name}-graph`, { full: true });
  }
  // Security last, after the two graphs were opened, so its memory views list them.
  await page.goto(`${base}/admin/security`);
  await settle(page);
  await shooter.shot(page, "admin", "security", { full: true });
  for (const p of await lightOnLight(page)) problems.push(`security 1440: light words on a light ground: ${p}`);
  const shared = await checkStoppedSharing(page, base);
  const session = await context.storageState();
  await context.close();
  problems.push(...(await shootPhone(browser, base, shooter, { session, mayaId, orgId, scale })));
  await shootActivity(browser, base, shooter, { session, mayaId, scale });
  if (shared.length) throw new Error(`usage statistics off:\n${shared.join("\n")}`);
  if (problems.length) throw new Error(`admin pages:\n${problems.join("\n")}`);
}

/** Every admin page at a phone's width, with the sideways scroll and light on light checks, and the menu opened once. */
async function shootPhone(browser, base, shooter, { session, mayaId, orgId, scale }) {
  const out = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: scale, storageState: session });
  const page = await context.newPage();
  await shooter.prepare(page);
  const all = [...PAGES, ["security", "/admin/security"], ["user", `/admin/users/${mayaId}`], ["organization", `/admin/organizations/${orgId}`]];
  for (const [name, path] of all) {
    await page.goto(`${base}${path}`);
    await settle(page);
    await pageRange(page, name);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (wide > 0) out.push(`${name} 390: the page scrolls ${wide}px sideways`);
    for (const p of await lightOnLight(page)) out.push(`${name} 390: light words on a light ground: ${p}`);
    await shooter.shot(page, "admin", `${name}-390`, { full: true, ...(name === "launch" ? { still: true } : {}), ...(name === "users" ? { clip: { x: 0, y: 0, width: 390, height: 3200 } } : {}) });
  }
  await page.goto(`${base}/admin/spending`);
  await settle(page);
  await page.getByRole("button", { name: "Spending" }).click();
  await page.waitForTimeout(300);
  await shooter.shot(page, "admin", "menu-390");
  await context.close();
  return out;
}

const FEATURE_TOTALS = ["tokensSaved", "contextImports", "transfers", "extractions", "coriChats", "actionRuns"];

/**
 * Theo shared for months, then turned usage statistics off and kept his
 * counts (seed/activity.mjs). Every JSON answer the admin pages get about
 * him must carry no feature count: not his row, not his page, not a place
 * or a cursor in a sort by chats or tokens.
 */
async function checkStoppedSharing(page, base) {
  const out = [];
  const get = async (path) => {
    const res = await page.request.get(`${base}${path}`);
    if (res.ok()) return res.json();
    out.push(`${path}: ${res.status()}`);
    return null;
  };
  const found = await get(`/api/admin/users?sort=joined&window=all&q=${STOPPED_SHARING}`);
  const row = found?.rows?.find((r) => r.username === STOPPED_SHARING);
  if (!row) return [...out, `${STOPPED_SHARING} is not on the Users page`];
  if (row.shareUsage !== false) out.push(`${STOPPED_SHARING} reads as sharing`);
  for (const k of ["chatsSaved", "memorySent", "tokensSent", "tokensSaved"]) if (row[k] !== 0) out.push(`their Users row carries ${k} ${row[k]}`);
  for (const range of ["30d", "12m"]) {
    const d = await get(`/api/admin/users/${row.id}?range=${range}&tz=Europe%2FBerlin`);
    if (!d) continue;
    const a = d.activity;
    if (a.shareUsage !== false) out.push(`their page over ${range} reads as sharing`);
    if (a.year.length || a.peak.length || a.breakdown.length) out.push(`their page over ${range} carries ${a.year.length} days, ${a.peak.length} peak cells and ${a.breakdown.length} breakdown rows`);
    for (const k of FEATURE_TOTALS) if (d.totals[k] !== 0) out.push(`their page over ${range} carries totals.${k} ${d.totals[k]}`);
    if (d.user.tokensSaved !== 0) out.push(`their page over ${range} carries user.tokensSaved ${d.user.tokensSaved}`);
  }
  for (const window of ["all", "30d"]) {
    for (const sort of ["chats", "tokens"]) {
      let after = null;
      for (let i = 0; i < 40; i += 1) {
        const p = await get(`/api/admin/users?sort=${sort}&window=${window}${after ? `&after=${encodeURIComponent(after)}` : ""}`);
        if (!p) break;
        if (p.rows.some((r) => r.id === row.id)) out.push(`the sort by ${sort} over ${window} lists them`);
        for (const r of p.rows) if (!r.shareUsage && (r.chatsSaved || r.memorySent || r.tokensSent || r.tokensSaved)) out.push(`${r.username} does not share and carries counts`);
        if (!p.next) break;
        after = p.next;
      }
    }
  }
  const stats = await get("/api/admin/statistics");
  if (stats?.topAccounts?.some((r) => r.id === row.id)) out.push("the top accounts by tokens saved list them");
  return out;
}

const ACTIVITY = (mayaId) => [
  ["statistics", "/admin"],
  ["users", "/admin/users"],
  ["user", `/admin/users/${mayaId}`],
];

/** The activity pages in both schemes at both widths, with the checks the brief asks for. */
async function shootActivity(browser, base, shooter, { session, mayaId, scale }) {
  const problems = [];
  for (const scheme of ["light", "dark"]) {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: scale, colorScheme: scheme, storageState: session, timezoneId: "Europe/Berlin" });
      const page = await context.newPage();
      await shooter.prepare(page);
      for (const [name, path] of ACTIVITY(mayaId)) {
        await page.goto(`${base}${path}`);
        await settle(page);
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (wide > 0) problems.push(`${name} ${width} ${scheme}: the page scrolls ${wide}px sideways`);
        if (name === "statistics") {
          // The year graph opens on its newest week.
          const seen = await page.evaluate(() => {
            const box = document.querySelector('[role="grid"]')?.closest(".overflow-x-auto");
            return box ? box.scrollLeft + box.clientWidth >= box.scrollWidth - 2 : false;
          });
          if (!seen) problems.push(`statistics ${width} ${scheme}: the newest week is not in view`);
        }
        await shooter.shot(page, "admin", `${name}-${width}-${scheme}`, { full: true, ...(name === "users" ? { clip: { x: 0, y: 0, width, height: width === 390 ? 3200 : 2200 } } : {}) });
        if (width === 1440) problems.push(...(await checkA11y(page, name, scheme)));
      }
      await context.close();
    }
  }
  if (problems.length) throw new Error(`activity pages:\n${problems.join("\n")}`);
}

/** axe on the grids and the table, then the year graph and peak grid from the keyboard. */
async function checkA11y(page, name, scheme) {
  const out = [];
  await page.addScriptTag({ path: AXE });
  const targets = name === "users" ? ["table"] : ['[role="grid"]'];
  const found = await page.evaluate(
    async ({ targets }) => {
      const nodes = targets.flatMap((t) => [...document.querySelectorAll(t)]);
      const res = [];
      for (const n of nodes) {
        const r = await window.axe.run(n, { runOnly: ["wcag2a", "wcag2aa", "best-practice"] });
        for (const v of r.violations) res.push(`${v.id}: ${v.help} (${v.nodes.length})`);
      }
      return { count: nodes.length, res };
    },
    { targets },
  );
  if (!found.count) out.push(`${name} ${scheme}: nothing to check`);
  for (const v of found.res) out.push(`${name} ${scheme} axe ${v}`);
  if (name !== "users" && scheme === "light") {
    for (const [i, grid] of (await page.locator('[role="grid"]').all()).entries()) {
      const cell = grid.locator('[role="gridcell"][tabindex="0"]');
      await cell.focus();
      const first = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowUp");
      const moved = await page.evaluate(() => ({ label: document.activeElement?.getAttribute("aria-label"), role: document.activeElement?.getAttribute("role") }));
      const readout = await grid.locator("xpath=following-sibling::p[1]").innerText();
      if (moved.role !== "gridcell" || moved.label === first) out.push(`${name} grid ${i}: the arrow keys do not move the focus`);
      if (moved.label && moved.label !== "No data" && readout.trim() !== moved.label) out.push(`${name} grid ${i}: the readout does not follow the focus`);
    }
  }
  if (name === "users") {
    const sort = page.getByRole("button", { name: /Chats saved/ });
    await sort.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => /Sorted by chats saved/.test(document.body.innerText), null, { timeout: 15_000 }).catch(() => out.push("users: Enter on a header did not sort"));
    const aria = await page.locator('th[aria-sort="descending"]').innerText().catch(() => "");
    if (!/Chats saved/i.test(aria)) out.push("users: the sorted header is not marked");
  }
  return out;
}
