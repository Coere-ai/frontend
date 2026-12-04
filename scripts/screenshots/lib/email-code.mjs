// The email codes of a run. The site's dev server writes every email to its
// local sink (src/lib/email/sink.ts) in a folder of the run's own, so the
// tool reads a code there as a person reads it in their inbox. No code is
// ever printed, and no picture shows one: a code step is taken with its
// boxes empty.

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/** The newest code the sink holds for `email`, sent at `since` or later. Waits up to `timeoutMs`. */
export async function codeFor(dir, email, since, timeoutMs = 30_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const names = (await readdir(dir).catch(() => [])).filter((n) => n.endsWith(".json")).sort().reverse();
    for (const name of names) {
      const mail = JSON.parse(await readFile(join(dir, name), "utf8"));
      if (mail.to !== email || Date.parse(mail.at) < since - 1000) continue;
      const code = /^(\d{6}) /.exec(mail.message?.subject ?? "")?.[1];
      if (code) return code;
    }
    if (Date.now() > end) throw new Error(`no email code arrived for ${email}`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

/**
 * Types `code` into a code step's six boxes as a person does, from the
 * first box (`#code`): each digit moves on to the next box, and the sixth
 * sends the form by itself, so nothing is pressed after it.
 */
export async function typeCode(page, code) {
  const first = page.locator("#code");
  await first.waitFor({ timeout: 60_000 });
  await first.focus();
  await page.keyboard.type(code);
}

/**
 * After Sign in was pressed at `since`: a known device goes straight on; a
 * new one gets the code step, which this types from the sink, and the
 * sixth digit sends. `before` runs while the code step shows with its boxes
 * still empty.
 */
export async function passSignInCode(page, { sinkDir, email, since, before }) {
  const field = page.locator("#code");
  const away = page.waitForURL((url) => !/\/sign-in/.test(url.pathname), { timeout: 60_000 }).then(() => "away", () => null);
  const step = field.waitFor({ timeout: 60_000 }).then(() => "code", () => null);
  const first = await Promise.race([away, step]);
  if (first !== "code") return;
  if (before) await before();
  // The sixth digit sends the form itself.
  await typeCode(page, await codeFor(sinkDir, email, since));
  await page.waitForURL((url) => !/\/sign-in/.test(url.pathname), { timeout: 60_000 });
}
