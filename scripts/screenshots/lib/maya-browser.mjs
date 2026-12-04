// Makes the extension Maya's, the way she would: install opens the connect
// page, she signs in with her password and the page connects Coere by
// itself, since Coere opened it and she signed in on the way; then her
// chats go into the Library and her memory file is imported on the Memory
// page, as Import memory does. After that the site's dashboard frames a
// Console that holds her chats and memory.

import { libraryConversations, libraryProjects } from "../maya/chats.mjs";
import { MAYA } from "../seed/people.mjs";
import { passSignInCode } from "./email-code.mjs";
import { engineCall, tabMatching } from "./extension.mjs";

const CONNECT = /^https:\/\/www\.coere\.ai\/(sign-in|connect)/;
const ONBOARDING = /^chrome-extension:\/\/([a-p]{32})\/onboarding\.html/;
const WELCOME = /^https:\/\/www\.coere\.ai\/welcome/;

/**
 * Install opens the connect page; Maya signs in, with the code from her
 * email since the browser is new, the page connects Coere with no press,
 * and coere.ai/welcome opens framing the extension's
 * onboarding. Returns that tab and the extension's id, read from the frame.
 */
export async function signInAndConnect(context, sinkDir) {
  const tab = await tabMatching(context, CONNECT);
  await tab.waitForLoadState("load");
  await tab.getByLabel("Username").fill(MAYA.username);
  await tab.getByLabel("Password", { exact: true }).fill(MAYA.password);
  const since = Date.now();
  await tab.getByRole("button", { name: "Sign in", exact: true }).click();
  // A browser the account has not seen asks for the code sent to her email.
  await passSignInCode(tab, { sinkDir, email: MAYA.email, since });
  await tab.waitForURL(/\/connect\?/, { timeout: 60_000 });
  // The connect page loads itself once as a whole document after a sign in (src/lib/connect/loaded-path.ts).
  await tab.waitForFunction(() => performance.getEntriesByType("navigation")[0]?.name.includes("/connect?"), null, { timeout: 30_000 });
  await tab.waitForLoadState("load");
  // No press: Coere answers that this request is its own, so the page connects by itself (docs/accounts.md 4, step 4).
  // Then coere.ai/welcome opens, in this tab or a new one, framing the extension's own onboarding page (6.9).
  const onboarding = await tabMatching(context, WELCOME).catch(async (error) => {
    const shown = tab.isClosed() ? "" : await tab.locator("main").innerText().catch(() => "");
    throw new Error(`${error.message}\nThe connect page showed: ${JSON.stringify(shown.slice(0, 600))}`);
  });
  let frame = null;
  for (const end = Date.now() + 60_000; !frame && Date.now() < end; await new Promise((r) => setTimeout(r, 250)))
    frame = onboarding.frames().find((f) => ONBOARDING.test(f.url())) ?? null;
  if (!frame) throw new Error("coere.ai/welcome framed no onboarding page");
  const extensionId = ONBOARDING.exec(frame.url())[1];
  return { extensionId, consoleUrl: `chrome-extension://${extensionId}/console.html`, welcome: onboarding };
}

export async function connectMaya(context, memoryFile, now, sinkDir) {
  const { extensionId, consoleUrl, welcome: onboarding } = await signInAndConnect(context, sinkDir);

  // Her chats, as Extract all would have saved them.
  await onboarding.goto(`${consoleUrl}?tab=home`);
  await onboarding.waitForTimeout(1500);
  for (const project of libraryProjects()) await engineCall(onboarding, "upsertProject", { project });
  await engineCall(onboarding, "upsertConversations", { convs: libraryConversations(now) });
  // The AIs she uses, chosen on Home's own cards.
  for (const id of ["chatgpt", "claude", "gemini"]) await onboarding.locator(`.cx-ai[data-platform="${id}"]`).getByRole("checkbox").check();

  // Her memory, imported from the file the way a person imports one.
  await onboarding.goto(`${consoleUrl}?tab=memory`);
  await onboarding.locator('input[type="file"][accept=".coere"]').setInputFiles(memoryFile, { timeout: 60_000 });
  const sheet = onboarding.getByRole("dialog", { name: "Import memory" });
  await sheet.waitFor({ timeout: 30_000 }).catch(() => {});
  await onboarding.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 120_000 }).catch(() => {});
  await onboarding.waitForTimeout(3000);
  const close = sheet.getByRole("button", { name: "Close" });
  if (await close.isVisible().catch(() => false)) await close.click();
  // Every chat is read already: the memory came with the file, so nothing waits for a build.
  for (const platform of ["chatgpt", "claude", "gemini"]) {
    const ids = libraryConversations(now).filter((c) => c.platform === platform).map((c) => c.platformConvId);
    await engineCall(onboarding, "memory.skipChats", { platform, ids }).catch(() => null);
  }
  return { extensionId, consoleUrl, page: onboarding };
}
