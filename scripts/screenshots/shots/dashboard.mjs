// The dashboard's pictures: coere.ai/dashboard framing the extension's own
// Console (the fake v4 build from coere-v2, with Maya's chats and memory),
// one picture per section, the Account card in Settings, a chat open in
// the Library, and Organization as an admin and as a member. Every picture
// is the real Console inside the real host page.

import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";

import { connectMaya } from "../lib/maya-browser.mjs";
import { launchWithExtension } from "../lib/extension.mjs";
import { startFakeAi } from "../lib/fake-ai-process.mjs";

const SITE = "https://www.coere.ai";

/** Opens a dashboard address and waits until the framed Console has drawn its section. */
async function openSection(page, path) {
  const frame = page.frameLocator(`iframe[title="Coere"]`);
  // The dev server sometimes drops a load while it compiles, so a section that does not draw is loaded again.
  for (let attempt = 1; ; attempt++) {
    await page.goto(`${SITE}${path}`);
    try {
      await frame.getByRole("tablist", { name: "Sections" }).waitFor({ timeout: 40_000 });
      break;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
  await page.waitForTimeout(3500);
  return frame;
}

/** Scrolls the framed Console so `target` sits near the top. */
async function scrollTo(target, room = 48) {
  await target.evaluate((el, gap) => {
    el.scrollIntoView({ block: "start" });
    // A little room above, so the card the target opens shows its top edge.
    let box = el.parentElement;
    while (box && box.scrollHeight <= box.clientHeight) box = box.parentElement;
    (box ?? document.scrollingElement)?.scrollBy(0, -gap);
  }, room);
  await target.page().waitForTimeout(900);
}

/**
 * Maya's backup, pushed as her extension pushes it: her memory file in her
 * staged place, then the site's commit, which stores it, builds her index
 * and merges Fernhill Creative's graph from her part and her coworkers'
 * parts in Storage. Her extension cannot push it at present: the site
 * stages each upload under one fixed name, and this extension build accepts
 * only a random one, so it never uploads. The tool stands in for that one
 * step with a device token of its own, then hands the stored copy to her
 * browser's device and removes its own. Waits until the graph is there.
 */
async function pushMemory(fake, siteUrl, memoryFile, orgId, mayaId) {
  const token = `coere_dev_${randomBytes(32).toString("base64url")}`;
  const { rows } = await fake.db.query(
    "insert into public.devices (user_id, name, token_hash, token_hint) values ($1, 'Screenshot tool', $2, $3) returning id",
    [mayaId, createHash("sha256").update(token).digest("hex"), token.slice(-4)],
  );
  const tool = rows[0].id;
  try {
    const staged = `${mayaId}/incoming/staged.coere`;
    await fake.storage.put(`memory/${staged}`, await readFile(memoryFile), "application/vnd.coere+zip");
    const res = await fetch(`${siteUrl}/api/v1/memory/commit`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ path: staged }),
    });
    if (!res.ok) throw new Error(`the memory commit answered ${res.status}`);
    await fake.db.query(
      "update public.memory_files set device_id = (select id from public.devices where user_id = $1 and id <> $2 order by created_at desc limit 1) where user_id = $1",
      [mayaId, tool],
    );
  } finally {
    await fake.db.query("delete from public.devices where id = $1", [tool]);
  }
  const end = Date.now() + 60_000;
  for (;;) {
    const { rows } = await fake.db.query("select entities from public.org_memory where org_id = $1", [orgId]);
    if (rows[0]?.entities > 0) return;
    if (Date.now() > end) throw new Error("Fernhill Creative's graph was not merged");
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export async function shootDashboard(playwright, shooter, { coereV2, proxy, supabaseSpki, memoryFile, fake, siteUrl, mayaId, orgId, now, scale, sinkDir }) {
  // Importing her memory file ends by linking it, which calls the Claude proxy.
  const ai = await startFakeAi(coereV2);
  proxy.useAi(ai.port);
  const browser = await launchWithExtension(playwright, { coereV2, proxy, supabaseSpki, viewport: { width: 1440, height: 1000 }, scale });
  try {
    await connectMaya(browser.context, memoryFile, now, sinkDir);
    const page = await browser.context.newPage();
    await shooter.prepare(page);
    await pushMemory(fake, siteUrl, memoryFile, orgId, mayaId);
    const s = (name, o) => shooter.shot(page, "dashboard", name, o);

    await openSection(page, "/dashboard");
    await s("home");

    let f = await openSection(page, "/dashboard/memory");
    await s("memory");
    // From the Graph and List switch down, so the build cards above it are wholly out of view rather than cut.
    await scrollTo(f.getByText("Graph", { exact: true }).first(), 16);
    await s("memory-graph");

    f = await openSection(page, "/dashboard/library");
    await s("library");
    const chat = f.getByText("Bend shoot logistics").first();
    await chat.focus().catch(() => {});
    await chat.click({ timeout: 10_000 }).catch(async () => chat.press("Enter"));
    await page.waitForTimeout(1500);
    await s("library-chat");

    f = await openSection(page, "/dashboard/settings");
    await s("settings");
    await scrollTo(f.getByRole("heading", { name: "Account", exact: true }));
    await s("settings-account");

    await openSection(page, "/dashboard/statistics");
    await s("statistics");

    f = await openSection(page, "/dashboard/organization");
    // From the shared graph down, so its root shows with the members' cards under it.
    await scrollTo(f.getByRole("heading", { name: "Shared memory", exact: true }));
    await s("organization-admin");
    await scrollTo(f.getByRole("heading", { name: "Members", exact: true }));
    await s("organization-admin-members");

    // The same section for a member: Maya's role set to member, as an admin's Make member would.
    await fake.db.query("update public.org_members set role = 'member' where user_id = $1", [mayaId]);
    f = await openSection(page, "/dashboard/organization");
    await s("organization-member");
    await fake.db.query("update public.org_members set role = 'admin' where user_id = $1", [mayaId]);

    // Phone width.
    await page.setViewportSize({ width: 390, height: 844 });
    await openSection(page, "/dashboard");
    await s("phone-home");
  } finally {
    await browser.close();
    proxy.useAi(null);
    ai.stop();
  }
}
