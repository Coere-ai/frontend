// The person's journey through thin v4, one step at a time, for
// scripts/e2e/thin-v4.mjs. Each step does what the person does where the
// page allows it, then reads what happened from the extension, the site's
// database and the fake sites. A step answers a short note, or
// `{ result: "partial", notes }` when part of it could not be shown here;
// it throws when it fails. Later steps build on earlier ones.

import { MAYA } from "../../screenshots/seed/people.mjs";
import { passSignInCode } from "../../screenshots/lib/email-code.mjs";
import { tabMatching, until, worker } from "./browser.mjs";

const SITE = "https://www.coere.ai";

const mayaId = (run) => run.stack.world.people.find((p) => p.email === MAYA.email).id;

async function rows(run, sql, params = []) {
  return (await run.stack.fake.db.query(sql, params)).rows;
}

async function one(run, sql, params = []) {
  return (await rows(run, sql, params))[0] ?? null;
}

/** chrome.storage.local in the extension, read from its worker. */
async function stored(run, key) {
  const w = await worker(run.browser.context, run.extensionId);
  return w.evaluate(async (k) => (await chrome.storage.local.get(k))[k] ?? null, key);
}

/** One bridge message from a coere.ai page, as the web Console sends it. */
async function bridge(page, extensionId, message) {
  return page.evaluate(([id, m]) => new Promise((resolve) => chrome.runtime.sendMessage(id, m, (r) => resolve(r ?? null))), [extensionId, message]);
}

/** A coere.ai page to send bridge messages from: the dashboard, which every thin message allows. */
async function dashboardPage(run) {
  if (run.state.dashboard && !run.state.dashboard.isClosed()) return run.state.dashboard;
  const page = await run.browser.context.newPage();
  await page.goto(`${SITE}/dashboard`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  run.state.dashboard = page;
  return page;
}

/** While waiting on a build, the minute tick pg_cron sends on a live project. */
async function withTicks(run, fn) {
  const timer = setInterval(() => void run.stack.tick().catch(() => undefined), 60_000);
  try {
    return await fn();
  } finally {
    clearInterval(timer);
  }
}

async function latestRun(run) {
  return one(run, "select id, kind, state, wait_reason, stop_class, chats, jobs_planned, jobs_done, jobs_failed, jobs_refused, memories_added, cost_micros, finish_seen_at from public.build_runs where user_id = $1 and started_at >= $2 order by started_at desc limit 1", [mayaId(run), run.since]);
}


/** One /app/call from a coere.ai page with its own session, as the web Console makes it. */
async function appCall(run, method, args) {
  const page = await dashboardPage(run);
  return page.evaluate(
    async ([m, a]) => {
      const res = await fetch("/api/v1/cloud/app/call", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(a === undefined ? { method: m } : { method: m, args: a }) });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(`/app/call ${m} answered ${res.status} ${body?.code ?? ""}`);
      return body.result;
    },
    [method, args],
  );
}

/** One engine call from an extension page, as the Console and the content scripts make them. */
async function engineCall(run, method, args) {
  const page = await extensionPage(run);
  return page.evaluate(
    async ([m, a]) => {
      const reply = await chrome.runtime.sendMessage({ ch: "coere", type: "engine.call", id: `walk-${Math.random().toString(36).slice(2)}`, method: m, args: a });
      if (!reply?.ok) throw new Error(`engine.call ${m}: ${reply?.error?.code ?? "no reply"}`);
      return reply.result;
    },
    [method, args],
  );
}

/** A page of the extension's own (the Allow page stays local in the shell), to send engine calls from. */
async function extensionPage(run) {
  if (run.state.extPage && !run.state.extPage.isClosed()) return run.state.extPage;
  const page = await run.browser.context.newPage();
  await page.goto(`chrome-extension://${run.extensionId}/console.html?tab=settings&local=1`);
  run.state.extPage = page;
  return page;
}

async function conventions(run) {
  const { FAKE_CONVENTIONS } = await import(`${run.coereV2}/tests/fake-sites/conventions.ts`);
  const { platformById } = await import(`${run.coereV2}/tests/fake-sites/platform-registry.ts`);
  return { FAKE_CONVENTIONS, platformById };
}

/** A name memory holds, found the way the Memory page's search finds one. */
async function knownName(run) {
  for (const conv of run.data.conversations) {
    for (const word of conv.title.split(/\s+/).filter((w) => w.length > 4)) {
      const r = await appCall(run, "memory.search", { q: word, limit: 5 }).catch(() => null);
      const hit = r?.hits?.find((h) => /^[A-Za-z0-9 ]+$/.test(h.node?.name ?? ""));
      if (hit) return hit.node.name;
    }
  }
  return null;
}

const BLOCK_OPEN = "[Context from Coere, my saved memory. Use it if it helps.]";

export const STEPS = [
  {
    n: 1,
    name: "Install and connect",
    async run(run) {
      const { context } = run.browser;
      const tab = await tabMatching(context, /^https:\/\/www\.coere\.ai\/(sign-in|sign-up|connect)/, 120_000);
      await tab.waitForLoadState("load");
      if (/\/sign-up/.test(tab.url())) await tab.goto(`${SITE}/sign-in?next=${encodeURIComponent(new URL(tab.url()).searchParams.get("next") ?? "/connect")}`);
      if (/\/connect/.test(tab.url())) await tab.waitForURL(/\/sign-(in|up)/, { timeout: 60_000 });
      await tab.getByLabel("Username").fill(MAYA.username, { timeout: 120_000 });
      await tab.getByLabel("Password", { exact: true }).fill(MAYA.password);
      const since = Date.now();
      await tab.getByRole("button", { name: "Sign in", exact: true }).click();
      await passSignInCode(tab, { sinkDir: run.stack.sinkDir, email: MAYA.email, since });
      const welcome = await tabMatching(context, /^https:\/\/www\.coere\.ai\/welcome/, 120_000);
      run.state.welcome = welcome;
      const account = await until(() => stored(run, "coere.account"), "the device token in the extension", 60_000);
      const device = await one(run, "select count(*)::int as n from public.devices where user_id = $1 and revoked_at is null", [mayaId(run)]);
      if (!device || device.n < 1) throw new Error("no device row on the site");
      return `connected as ${MAYA.username}; ${device.n} live device; token stored (${Object.keys(account).length} fields)`;
    },
  },
  {
    n: 2,
    name: "Onboarding",
    async run(run) {
      const page = run.state.welcome;
      await page.waitForLoadState("load");
      const choose = (id) => page.locator(`.cx-ai[data-platform="${id}"]`).getByRole("checkbox");
      await choose("chatgpt").waitFor({ timeout: 120_000 });
      for (const id of run.platforms) await choose(id).check();
      await page.locator(".ob-save").first().click();
      await page.locator(".ob-confirm-start").click({ timeout: 60_000 });
      const status = await until(async () => {
        const s = await bridge(page, run.extensionId, { type: "coere.extract.status" });
        return s && s.state !== "idle" ? s : null;
      }, "Extract all to start from /welcome's Start", 60_000);
      return `chose ${run.platforms.join(", ")}; Start ran Extract all over the bridge (${status.state})`;
    },
  },
  {
    n: 3,
    name: "Extract all on fake ChatGPT, Claude, Gemini",
    async run(run) {
      const page = run.state.welcome;
      const done = await until(async () => {
        const s = await bridge(page, run.extensionId, { type: "coere.extract.status" });
        return s && (s.state === "done" || s.state === "stopped" || s.state === "failed") ? s : null;
      }, "Extract all to end", 600_000, 2000);
      const apiCalls = run.platforms.map((p) => `${p} ${run.stack.sites.servers[p].log.ofKind("api").length}`).join(", ");
      run.state.extracted = done;
      if (done.state !== "done") throw new Error(`Extract all ended ${done.state}: ${done.saved} saved, ${done.failed} failed of ${done.total}`);
      const expected = run.data.conversations.length;
      return { result: done.saved >= expected && done.failed === 0 ? "pass" : "partial", notes: `${done.saved} saved, ${done.failed} failed of ${done.total} (corpus ${expected}); API calls ${apiCalls}` };
    },
  },
  {
    n: 4,
    name: "Chats upload",
    async run(run) {
      const want = run.state.extracted?.saved ?? run.data.conversations.length;
      const got = await until(async () => {
        const r = await one(run, "select count(*)::int as n from public.chats where user_id = $1", [mayaId(run)]);
        return r && r.n >= want ? r.n : null;
      }, `${want} chats in the chats table`, 300_000, 2000);
      const page = await dashboardPage(run);
      const outbox = await until(async () => {
        const o = await bridge(page, run.extensionId, { type: "coere.outbox" });
        return o && o.count === 0 ? o : null;
      }, "the outbox to empty", 120_000);
      const lib = await one(run, "select chats, bytes from public.chat_libraries where user_id = $1", [mayaId(run)]);
      return `${got} chats on coere.ai (library says ${lib?.chats ?? "?"}), outbox ${outbox.count}`;
    },
  },
  {
    n: 5,
    name: "First build to memories, with the finish screen",
    async run(run) {
      // The first run, then any update run the uploads started, until no run is active.
      const r = await withTicks(run, () =>
        until(async () => {
          const active = await one(run, "select 1 as x from public.build_runs where user_id = $1 and started_at >= $2 and state in ('queued', 'running', 'waiting', 'paused')", [mayaId(run), run.since]);
          const first = await one(run, "select id, kind, state, wait_reason, stop_class, chats, jobs_planned, jobs_done, jobs_failed, jobs_refused, memories_added, cost_micros from public.build_runs where user_id = $1 and started_at >= $2 and kind = 'first' order by started_at limit 1", [mayaId(run), run.since]);
          return !active && first && ["done", "failed", "stopped"].includes(first.state) ? first : null;
        }, "the first build to end", 900_000, 3000),
      );
      const all = await one(run, "select count(*)::int as runs, coalesce(sum(memories_added), 0)::int as memories, coalesce(sum(cost_micros), 0)::bigint as cost from public.build_runs where user_id = $1 and started_at >= $2", [mayaId(run), run.since]);
      run.state.firstRun = r;
      const steps = await one(run, "select count(*)::int as n from public.build_steps where run_id = $1", [r.id]);
      const events = await one(run, "select count(*)::int as n from public.build_events where run_id = $1", [r.id]);
      const classes = (await rows(run, "select coalesce(class, 'ok') as c, count(*)::int as n from public.build_events where run_id = $1 group by 1", [r.id])).map((x) => `${x.c} ${x.n}`).join(", ");
      if (r.state !== "done") throw new Error(`the build ended ${r.state} (${r.stop_class ?? r.wait_reason ?? ""}; events ${classes})`);
      if (Number(all.memories) <= 0) throw new Error(`the ${r.kind} build saved no memories (${r.chats} chats, ${r.jobs_planned} jobs planned, ${r.jobs_done} done, ${r.jobs_failed} failed, ${r.jobs_refused} refused; events ${classes || "none"})`);
      const finish = await tabMatching(run.browser.context, /\/dashboard\/memory\?(.*&)?finish=1/, 120_000).catch(() => null);
      const finishText = finish ? await finish.locator("body").innerText({ timeout: 60_000 }).catch(() => "") : "";
      const note = `first run ${r.state}: ${r.chats} chats, ${r.memories_added} memories, ${r.jobs_done} jobs, ${steps.n} steps, ${events.n} events; all ${all.runs} runs: ${all.memories} memories, $${(Number(all.cost) / 1e6).toFixed(2)}`;
      if (!finish) return { result: "partial", notes: `${note}; no finish tab opened` };
      return `${note}; finish tab opened (${finishText.split("\n").find((l) => l.trim().length > 0)?.slice(0, 60) ?? "empty"})`;
    },
  },
  {
    n: 6,
    name: "Importing on each fake site through the strip and send hook",
    async run(run) {
      const { FAKE_CONVENTIONS, platformById } = await conventions(run);
      const name = await knownName(run);
      if (!name) throw new Error("memory.search found no name to ask about");
      const before = await one(run, "select count(*)::int as n from public.cloud_context_receipts where user_id = $1", [mayaId(run)]).catch(() => ({ n: 0 }));
      const notes = [];
      let added = 0;
      for (const platform of run.platforms) {
        const tab = await run.browser.context.newPage();
        const dom = FAKE_CONVENTIONS[platform].dom;
        await tab.goto(`https://${platformById(platform).hosts[0]}${FAKE_CONVENTIONS[platform].urls.newChatPath}`);
        const draft = `What should I do next about ${name}?`;
        await tab.locator(dom.composer).first().click({ timeout: 60_000 });
        await tab.keyboard.type(draft, { delay: 15 });
        const strip = tab.locator("[data-coere-context-strip] .coere-ctx-strip");
        const shown = await strip.first().waitFor({ timeout: 30_000 }).then(() => true, () => false);
        const says = shown ? (await strip.first().innerText().catch(() => "")).split("\n")[0] : "";
        // The answer is in once the strip names what goes; the send never waits for it.
        await until(async () => /will add|Coere added|memor/i.test((await strip.first().innerText().catch(() => "")) || ""), "the strip's answer", 20_000).catch(() => undefined);
        await tab.locator(dom.composer).first().focus();
        await tab.keyboard.press("Enter");
        await until(async () => {
          const n = await tab.evaluate(() => window.__coereFake?.sends.length ?? 0);
          return n > 0 ? n : null;
        }, "the site to see the send", 20_000);
        await tab.waitForTimeout(1500);
        const count = await tab.evaluate(() => window.__coereFake?.sends.length ?? 0);
        const sent = (await tab.evaluate(() => window.__coereFakeSentText ?? []))[0] ?? "";
        const withBlock = sent.includes(BLOCK_OPEN) && sent.trimEnd().endsWith(draft);
        if (count !== 1) throw new Error(`${platform}: one Enter sent ${count} times`);
        if (withBlock) added += 1;
        notes.push(`${platform}: strip ${shown ? `"${says.slice(0, 40)}"` : "not shown"}, 1 send${withBlock ? " with memory" : " without memory"}`);
        await tab.close();
      }
      const after = await until(async () => {
        const r = await one(run, "select count(*)::int as n from public.cloud_context_receipts where user_id = $1", [mayaId(run)]).catch(() => null);
        return r && r.n > (before?.n ?? 0) ? r : null;
      }, "the durable receipts", 20_000).catch(() => null);
      const result = added === run.platforms.length ? "pass" : added > 0 ? "partial" : "fail";
      return { result, notes: `asked about "${name}"; ${notes.join("; ")}; receipts on coere.ai ${after ? after.n - (before?.n ?? 0) : 0}` };
    },
  },
  {
    n: 7,
    name: "Recall",
    async run(run) {
      const { FAKE_CONVENTIONS, platformById } = await conventions(run);
      const platform = "claude";
      const conv = run.data.conversations.find((c) => c.platform === "chatgpt") ?? run.data.conversations[0];
      const word = conv.title.split(/\s+/).filter((w) => w.length > 3).sort((a, b) => b.length - a.length)[0];
      const tab = await run.browser.context.newPage();
      await tab.goto(`https://${platformById(platform).hosts[0]}${FAKE_CONVENTIONS[platform].urls.newChatPath}`);
      await tab.locator(FAKE_CONVENTIONS[platform].dom.composer).first().click({ timeout: 60_000 });
      await tab.keyboard.press("Alt+Shift+KeyM");
      const read = () =>
        tab.evaluate(() => {
          const root = document.getElementById("coere-root")?.shadowRoot;
          const panel = root?.querySelector("[data-coere-recall]") ?? null;
          const cards = [...(root?.querySelectorAll("[data-coere-recall] [role='option']") ?? [])].map((o) => o.querySelector(".coere-card-title, .coere-row-title")?.textContent ?? "");
          return { open: panel !== null, cards };
        });
      await until(async () => (await read()).open, "Search chats to open", 20_000);
      await tab.keyboard.type(word, { delay: 30 });
      const shown = await until(async () => {
        const r = await read();
        return r.cards.length > 0 ? r : null;
      }, `results for "${word}"`, 30_000);
      const sends = await tab.evaluate(() => window.__coereFake?.sends.length ?? 0);
      await tab.close();
      if (sends !== 0) throw new Error("Search chats sent something to the site");
      const found = shown.cards.some((t) => t.includes(conv.title));
      return { result: found ? "pass" : "partial", notes: `typed "${word}": ${shown.cards.length} results${found ? `, "${conv.title}" among them` : `, the chat titled "${conv.title}" not among them`}` };
    },
  },
  {
    n: 8,
    name: "The Library",
    async run(run) {
      const tab = await run.browser.context.newPage();
      await tab.goto(`chrome-extension://${run.extensionId}/console.html?tab=library`);
      const frame = await until(async () => tab.frames().find((f) => /\/dashboard\/library\?(.*&)?shell=ext/.test(f.url())) ?? null, "the shell to frame /dashboard/library", 60_000);
      const want = (await one(run, "select count(*)::int as n from public.chats where user_id = $1", [mayaId(run)]))?.n ?? 0;
      const text = await until(async () => {
        const t = await frame.locator("body").innerText().catch(() => "");
        return new RegExp(`\\b${want}\\s*\\n?\\s*Chats`).test(t) ? t : null;
      }, `the Library to count ${want} chats`, 60_000);
      const titles = run.data.conversations.filter((c) => text.includes(c.title)).length;
      await tab.close();
      return `console.html framed /dashboard/library?shell=ext; it counts ${want} chats, as coere.ai holds; ${titles} titles in view`;
    },
  },
  {
    n: 9,
    name: "Settings changes during a build",
    async run(run) {
      run.stack.upstream.delay(4000);
      try {
        const before = await appCall(run, "memory.settings", undefined);
        const firstDone = await latestRun(run);
        // A chat saved after the first build starts an update run at once, as the extension built each saved chat.
        const conv = { ...run.data.conversations[0], platformConvId: "walkthrough-new-chat", title: "Walkthrough planting notes", capturedAt: new Date().toISOString(), messages: [{ role: "user", text: "We moved the tomato beds to the south fence and added mulch." }, { role: "assistant", text: "Good choice. South light and mulch help tomatoes." }] };
        await engineCall(run, "upsertConversation", { conv, manual: true });
        const running = await withTicks(run, () =>
          until(async () => {
            const r = await latestRun(run);
            const lease = await one(run, "select holder, until from public.account_leases where user_id = $1", [mayaId(run)]);
            return r && r.id !== firstDone?.id && r.state === "running" && lease?.holder?.startsWith("step:") && Date.parse(lease.until) > Date.now() ? r : null;
          }, "an update run with a step holding the lease", 240_000, 1000),
        );
        const flip = !before.showTrivia;
        const t0 = Date.now();
        const saved = await appCall(run, "memory.setSettings", { showTrivia: flip });
        const answerMs = Date.now() - t0;
        if (saved.showTrivia !== flip) throw new Error("the page's own answer did not carry the change");
        const kept = await one(run, "select count(*)::int as n from public.memory_page_calls where user_id = $1", [mayaId(run)]).catch(() => null);
        run.stack.upstream.delay(0);
        const ended = await withTicks(run, () =>
          until(async () => {
            const r = await latestRun(run);
            return r && r.id === running.id && ["done", "failed", "stopped", "paused"].includes(r.state) ? r : null;
          }, "the update run to end", 600_000, 3000),
        );
        const after = await appCall(run, "memory.settings", undefined);
        const left = await one(run, "select count(*)::int as n from public.memory_page_calls where user_id = $1", [mayaId(run)]).catch(() => null);
        if (after.showTrivia !== flip) throw new Error("the change made during the build was lost");
        return `answered in ${answerMs} ms during step; ${kept?.n ?? "?"} page call kept for the step, ${left?.n ?? "?"} left after; update run ${ended.state} with ${ended.memories_added} memories added; the change stayed`;
      } finally {
        run.stack.upstream.delay(0);
      }
    },
  },
  {
    n: 10,
    name: "Reset memory and Reset everything from admin",
    async run(run) {
      const id = mayaId(run);
      const admin = await run.browser.context.newPage();
      await admin.goto(`${SITE}/admin`);
      await admin.fill("#username", run.admin.user, { timeout: 60_000 });
      await admin.fill("#password", run.admin.password);
      await admin.click("button[type=submit]");
      await admin.getByRole("button", { name: "Sign out" }).waitFor({ timeout: 60_000 });
      await admin.goto(`${SITE}/admin/users/${id}`);
      // The admin's button where it renders; else the same database function its action calls (noted as partial).
      let byUi = true;
      const press = async (label, fn) => {
        const button = admin.getByRole("button", { name: label, exact: true }).first();
        if (await button.isVisible({ timeout: 45_000 }).catch(() => false)) {
          await button.click();
          await admin.getByRole("dialog").getByRole("button", { name: label, exact: true }).click();
        } else {
          byUi = false;
          await run.stack.fake.db.query(`select public.${fn}($1)`, [id]);
        }
      };

      // Reset memory: coere.ai deletes the memory, keeps the chats; the extension runs the first run again.
      await press("Reset memory", "reset_account_memory");
      await until(async () => !(await one(run, "select 1 as x from public.memory_stores where user_id = $1", [id])), "the memory row to go", 60_000);
      const chats = await one(run, "select count(*)::int as n from public.chats where user_id = $1", [id]);
      // The status poller's next /state read applies it: nudge one by a page call.
      await appCall(run, "memory.status", undefined).catch(() => null);
      await engineCall(run, "memory.status", undefined).catch(() => null);
      await until(async () => {
        await engineCall(run, "memory.status", undefined).catch(() => null);
        const r = await stored(run, "coere.memory.reset");
        return r?.applied ? r : null;
      }, "the extension to apply Reset memory", 180_000, 5000);
      const onboardingGone = (await stored(run, "coere.onboarding")) === null;
      const acked = await until(async () => (await one(run, "select memory_reset_applied_at from public.profiles where id = $1", [id]))?.memory_reset_applied_at ?? null, "coere.ai to hear the reset applied", 60_000).catch(() => null);

      // Reset everything: chats go too, and the extension wipes what waits to upload.
      await admin.reload();
      await press("Reset everything", "reset_account_everything");
      await until(async () => (await one(run, "select count(*)::int as n from public.chats where user_id = $1", [id]))?.n === 0, "the chats to go", 60_000);
      await engineCall(run, "memory.status", undefined).catch(() => null);
      const fullApplied = await until(async () => {
        await engineCall(run, "memory.status", undefined).catch(() => null);
        const r = await stored(run, "coere.reset.full");
        return r?.applied ? r : null;
      }, "the extension to apply Reset everything", 180_000, 5000).catch(() => null);
      await admin.close();
      const notes = `${byUi ? "from the admin page" : "admin page did not render its cards; reset by the same database functions"}; Reset memory: memory row gone, ${chats.n} chats kept, extension applied it${onboardingGone ? " and cleared the first run" : ""}${acked ? ", coere.ai heard" : ""}; Reset everything: chats gone${fullApplied ? ", extension applied it" : ", extension did not report it"}`;
      return { result: fullApplied && onboardingGone && byUi ? "pass" : "partial", notes };
    },
  },
  {
    n: 11,
    name: "Offline then online",
    async run(run) {
      const id = mayaId(run);
      const before = (await one(run, "select count(*)::int as n from public.chats where user_id = $1", [id]))?.n ?? 0;
      run.stack.gate.shut();
      try {
        const conv = { ...run.data.conversations[1], platformConvId: "walkthrough-offline-chat", title: "Walkthrough offline notes", capturedAt: new Date().toISOString() };
        await engineCall(run, "upsertConversation", { conv, manual: true });
        const waiting = await (await extensionPage(run)).evaluate(
          () =>
            new Promise((resolve) => {
              const req = indexedDB.open("coere-outbox");
              req.onsuccess = () => {
                const tx = req.result.transaction("items", "readonly").objectStore("items").getAll();
                tx.onsuccess = () => resolve(tx.result.filter((r) => r.kind === "chat").map((r) => r.key));
              };
              req.onerror = () => resolve([]);
            }),
        );
        if (!waiting.includes("claude:walkthrough-offline-chat") && !waiting.some((k) => k.endsWith(":walkthrough-offline-chat"))) throw new Error(`the chat is not in the outbox (${waiting.length} waiting)`);
        const shell = await run.browser.context.newPage();
        await shell.goto(`chrome-extension://${run.extensionId}/console.html?tab=home`);
        const offline = await until(async () => /Offline|out of reach/i.test(await shell.locator("body").innerText().catch(() => "")), "the shell's offline card", 30_000).catch(() => false);
        await shell.close();
        run.stack.gate.reopen();
        const up = await until(async () => {
          const r = await one(run, "select count(*)::int as n from public.chats where user_id = $1 and chat_key like '%walkthrough-offline-chat'", [id]);
          return r?.n === 1 ? r : null;
        }, "the waiting chat to upload once coere.ai is back", 240_000, 2000);
        return { result: offline ? "pass" : "partial", notes: `saved offline into the outbox; the shell ${offline ? "showed its offline card" : "showed no offline card"}; uploaded once back (${before} -> ${before + up.n} chats)` };
      } finally {
        run.stack.gate.reopen();
      }
    },
  },
  {
    n: 12,
    name: "Kill switch and minimum version",
    async run(run) {
      const { rulesDoc } = await import("./cloud-proxy.mjs");
      if (!run.stack.cloudProxy) return { result: "partial", notes: "in process the rules are the bundled published file; the switches are shown in the run with apps/cloud on its own" };
      const id = mayaId(run);
      const count = async () => (await one(run, "select count(*)::int as n from public.chats where user_id = $1 and chat_key like '%walkthrough-switch-%'", [id]))?.n ?? 0;
      const save = (n) => engineCall(run, "upsertConversation", { conv: { ...run.data.conversations[2], platformConvId: `walkthrough-switch-${n}`, title: `Walkthrough switch ${n}`, capturedAt: new Date().toISOString() }, manual: true }).catch((e) => e);
      // The site keeps the rules a minute; each change waits that out.
      const settle = () => new Promise((r) => setTimeout(r, 65_000));

      run.stack.cloudProxy.setRules(rulesDoc(900, { flags: { capture: false, autoCapture: false, import: true, sites: {} } }));
      await settle();
      await save(1);
      await new Promise((r) => setTimeout(r, 30_000));
      const heldBySwitch = (await count()) === 0;

      run.stack.cloudProxy.setRules(rulesDoc(901, { minVersion: "99.0.0" }));
      await settle();
      const page = await dashboardPage(run);
      const outboxDuringMin = await bridge(page, run.extensionId, { type: "coere.outbox" });
      await new Promise((r) => setTimeout(r, 30_000));
      const heldByVersion = (await count()) === 0;

      run.stack.cloudProxy.setRules(null);
      await settle();
      await save(2);
      const drained = await until(async () => ((await count()) >= 2 ? true : null), "the held chats to upload once the switches are back", 300_000, 3000).catch(() => false);
      const notes = `capture off: upload held ${heldBySwitch ? "yes" : "no"}; minimum 99.0.0: held ${heldByVersion ? "yes" : "no"} (${outboxDuringMin?.count ?? "?"} waiting); back on: ${drained ? "both uploaded" : "not uploaded"}`;
      return { result: heldBySwitch && heldByVersion && drained ? "pass" : "fail", notes };
    },
  },
  {
    n: 92,
    name: "Probe uploads (debugging only)",
    debugOnly: true,
    async run(run) {
      await new Promise((r) => setTimeout(r, 40_000));
      const site = run.stack.next.log().split("\n").filter((l) => /cloud\/chats|cloud\/state|Error|error/.test(l)).slice(-12).join(" ~ ");
      const cloud = run.stack.cloud.log().split("\n").filter((l) => l.trim()).slice(-15).join(" ~ ");
      const n = await one(run, "select count(*)::int as n from public.chats", []);
      return `chats ${n?.n} || answers: ${run.stack.cloudProxy.seen.answers.slice(0, 4).join(" ~ ")} ... ${run.stack.cloudProxy.seen.answers.slice(-2).join(" ~ ")} || site: ${site.slice(0, 300)} || cloud: ${cloud} || console: ${run.console.filter((l) => /worker/.test(l)).slice(-8).join(" ~ ")}`;
    },
  },
];
