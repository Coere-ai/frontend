import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sinkAllowed } from "./config";
import type { EmailMessage } from "./templates";

/**
 * The local email sink: on a developer's machine and in the screenshot and
 * check runs, a message is written as one JSON file to EMAIL_SINK_DIR (or a
 * folder in the system's temp folder) instead of being sent. Nothing is
 * printed, since the message holds a code. emailSetup() picks it only where
 * sinkAllowed() holds, and it checks again here, so it can never run in
 * production.
 */

export function sinkDir(env: Record<string, string | undefined> = process.env): string {
  return env.EMAIL_SINK_DIR || join(tmpdir(), "coere-email-sink");
}

export interface SunkEmail {
  to: string;
  kind: string;
  at: string;
  message: EmailMessage;
}

export async function sinkEmail(to: string, kind: string, message: EmailMessage): Promise<string> {
  if (!sinkAllowed(process.env)) throw new Error("the email sink never runs in production");
  const dir = sinkDir();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const at = new Date().toISOString();
  const id = `sink_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  await writeFile(join(dir, `${id}.json`), JSON.stringify({ to, kind, at, message } satisfies SunkEmail), { mode: 0o600 });
  return id;
}

/** The newest message the sink holds for this address, for the screenshot and check runs. */
export async function lastSunk(to: string, dir = sinkDir()): Promise<SunkEmail | null> {
  // Only the screenshot and check runs read the sink; the comments keep the build from tracing the whole project for it.
  const names = (await readdir(/*turbopackIgnore: true*/ dir).catch(() => [] as string[])).filter((n) => n.endsWith(".json")).sort().reverse();
  for (const name of names) {
    const mail = JSON.parse(await readFile(/*turbopackIgnore: true*/ join(dir, name), "utf8")) as SunkEmail;
    if (mail.to === to) return mail;
  }
  return null;
}
