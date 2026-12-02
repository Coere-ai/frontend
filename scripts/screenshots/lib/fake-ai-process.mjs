// Starts coere-v2's fake Claude (fake-ai.mjs) under tsx for the areas where
// the extension calls the Claude proxy: the welcome page's live build, and
// the dashboard, where an imported memory file is linked before it is
// backed up. The host proxy hands the proxy's calls to it (host-proxy.mjs).

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** Starts the fake Claude and waits for the port it prints. */
export async function startFakeAi(coereV2) {
  const child = spawn("npx", ["tsx", "scripts/screenshots/lib/fake-ai.mjs", coereV2], { cwd: ROOT, stdio: ["pipe", "pipe", "inherit"] });
  const lines = createInterface({ input: child.stdout });
  const port = await new Promise((resolve, reject) => {
    child.once("exit", (code) => reject(new Error(`the fake AI exited with ${code}`)));
    lines.on("line", (line) => {
      const m = /^port (\d+)$/.exec(line);
      if (m) resolve(Number(m[1]));
    });
  });
  return { port, stop: () => child.stdin.end() };
}
