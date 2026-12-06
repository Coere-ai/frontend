// Starts the whole thin v4 stack on this computer, in order, for the
// walkthrough (scripts/e2e/thin-v4.mjs), and stops it again:
//
// 1. the screenshot tool's fake Supabase (PGlite with every migration the
//    site has, file 17 and file 18 included) and its made up world;
// 2. coere-v2's fake Claude and fake Jev (upstream.mjs);
// 3. coere-v2's apps/cloud, built (`next build`), on `next start`;
// 4. a proxy in front of it that can swap the rules document (cloud-proxy.mjs);
// 5. the site on `next dev`, its front door pointed at that proxy, its
//    Claude and Jev proxies' last hop at the fakes (redirect.mjs);
// 6. the screenshot tool's https proxy that serves the site as
//    www.coere.ai, behind a relay the walkthrough can shut (gate.mjs);
// 7. coere-v2's fake AI sites over https on their real host names.
//
// Secrets are made for the run and never printed.

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PUBLISHABLE_KEY, SECRET_KEY, startFakeSupabase } from "../../screenshots/fake-supabase/server.mjs";
import { seed } from "../../screenshots/seed/index.mjs";
import { MAYA } from "../../screenshots/seed/people.mjs";
import { startHostProxy } from "../../screenshots/lib/host-proxy.mjs";
import { startNext } from "../../screenshots/lib/next.mjs";
import { startCloudProxy } from "./cloud-proxy.mjs";
import { startGate } from "./gate.mjs";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const REDIRECT = pathToFileURL(fileURLToPath(new URL("./redirect.mjs", import.meta.url))).href;
const PROXY_KEYS = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy"];

const secret = () => randomBytes(32).toString("base64url");

/** coere-v2's fake Claude and Jev, under tsx; resolves with their ports. */
async function startUpstream(coereV2) {
  const child = spawn("npx", ["tsx", "scripts/e2e/thin/upstream.mjs", coereV2], { cwd: ROOT, stdio: ["pipe", "pipe", "inherit"] });
  const lines = createInterface({ input: child.stdout });
  const counted = [];
  const ports = await new Promise((resolve, reject) => {
    child.once("exit", (code) => reject(new Error(`the fake upstream exited with ${code}`)));
    lines.on("line", (line) => {
      const m = /^ports (\d+) (\d+)$/.exec(line);
      if (m) resolve({ claude: Number(m[1]), jev: Number(m[2]) });
      const c = /^counts (\d+) (\d+)$/.exec(line);
      if (c) counted.shift()?.({ claude: Number(c[1]), jev: Number(c[2]) });
    });
  });
  return {
    ...ports,
    delay: (ms) => child.stdin.write(`delay ${ms}\n`),
    counts: () => new Promise((resolve) => (counted.push(resolve), child.stdin.write("counts\n"))),
    stop: () => child.stdin.end(),
  };
}

/** apps/cloud's built app on next start; waits for it to answer. */
async function startCloud(coereV2, { port, env }) {
  const dir = join(coereV2, "apps/cloud");
  if (!existsSync(join(dir, ".next", "BUILD_ID"))) throw new Error(`apps/cloud is not built. In coere-v2 run: pnpm --filter @coere/cloud run build`);
  const proxy = Object.fromEntries(PROXY_KEYS.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  const child = spawn("npx", ["next", "start", "--port", String(port)], {
    cwd: dir,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "production", ...proxy, ...env },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let log = "";
  const keep = (b) => {
    log = (log + b.toString()).slice(-40_000);
    if (process.env.THIN_VERBOSE) process.stdout.write(`[cloud] ${b}`);
  };
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  const deadline = Date.now() + 120_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`apps/cloud exited:\n${log}`);
    try {
      // The rules route needs no credential: not found until a document is published, an answer either way.
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/cloud/rules`);
      if (res.status === 404 || res.ok) break;
    } catch {
      // Not listening yet.
    }
    if (Date.now() > deadline) throw new Error(`apps/cloud did not answer in time:\n${log}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  return {
    log: () => log,
    stop: async () => {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        // Already gone.
      }
      await new Promise((r) => setTimeout(r, 500));
    },
  };
}

/** A free port on 127.0.0.1. */
async function freePort() {
  const { createServer } = await import("node:net");
  const s = createServer();
  await new Promise((resolve) => s.listen(0, "127.0.0.1", resolve));
  const port = s.address().port;
  await new Promise((resolve) => s.close(resolve));
  return port;
}

/** The site on `next start` from its last `npm run build`, for the in-process mode. */
async function startNextBuilt({ port, env }) {
  if (!existsSync(join(ROOT, ".next", "BUILD_ID"))) throw new Error("The site is not built. Run npm run build first.");
  const proxy = Object.fromEntries(PROXY_KEYS.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  const child = spawn("npx", ["next", "start", "-p", String(port)], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: process.env.HOME, NEXT_TELEMETRY_DISABLED: "1", ...proxy, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let log = "";
  const keep = (b) => {
    log = (log + b.toString()).slice(-40_000);
    if (process.env.THIN_VERBOSE) process.stdout.write(`[site] ${b}`);
  };
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  const deadline = Date.now() + 120_000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`next start exited:\n${log}`);
    if (await fetch(`http://localhost:${port}/privacy`).then((r) => r.ok, () => false)) break;
    if (Date.now() > deadline) throw new Error(`next start did not answer in time:\n${log}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  return {
    url: `http://localhost:${port}`,
    log: () => log,
    stop: async () => {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        // Already gone.
      }
      await new Promise((r) => setTimeout(r, 500));
    },
  };
}

/**
 * `inProcess`: the one project the owner deploys. No apps/cloud process and
 * no COERE_CLOUD_ORIGIN; the site, built and on next start, runs apps/cloud
 * from vendor/coere-cloud (npm run sync:cloud) inside its front door.
 */
export async function startThinStack({ coereV2, user, password, extensionId, sitePort = 3230, platforms, data, now = Date.now(), inProcess = false }) {
  const stopping = [];
  const stop = async () => {
    for (const s of stopping.reverse()) await s().catch(() => undefined);
  };
  try {
    const fake = await startFakeSupabase();
    stopping.push(() => fake.close());
    const world = await seed(fake, now);
    // The walkthrough's Maya is new to thin v4: the admin Builds tab's made up runs for her would
    // count as her first build, and her uploads would start update runs in its place.
    await fake.db.query("delete from public.build_runs where user_id = (select id from public.profiles where email = $1)", [MAYA.email]);
    const upstream = await startUpstream(coereV2);
    stopping.push(async () => upstream.stop());

    const serviceSecret = secret();
    const tickSecret = secret();
    const cloudPort = await freePort();
    const site = `http://127.0.0.1:${sitePort}`;
    const cloud = inProcess ? null : await startCloud(coereV2, {
      port: cloudPort,
      env: {
        SUPABASE_URL: fake.url,
        SUPABASE_SECRET_KEY: SECRET_KEY,
        NODE_EXTRA_CA_CERTS: fake.tls.certPath,
        COERE_SERVICE_SECRET: serviceSecret,
        // apps/cloud reaches the site's proxies and tick directly, as it reaches www.coere.ai in region.
        COERE_SITE_URL: site,
        COERE_CLOUD_TICK_SECRET: tickSecret,
        COERE_CLOUD_TICK_URL: `${site}/api/v1/cloud/build/tick`,
      },
    });
    if (cloud) stopping.push(() => cloud.stop());
    // Started once apps/cloud holds its port, so the two never take the same one.
    const cloudProxy = inProcess ? null : await startCloudProxy(cloudPort);
    if (cloudProxy) stopping.push(() => cloudProxy.close());

    const sinkDir = mkdtempSync(join(tmpdir(), "coere-thin-mail-"));
    stopping.push(async () => rmSync(sinkDir, { recursive: true, force: true }));
    const next = await (inProcess ? startNextBuilt : startNext)({
      port: sitePort,
      env: {
        SUPABASE_URL: fake.url,
        NODE_EXTRA_CA_CERTS: fake.tls.certPath,
        SUPABASE_SECRET_KEY: SECRET_KEY,
        SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
        SECURITY_SALT: randomBytes(24).toString("hex"),
        USER: user,
        PASSWORD: password,
        EMAIL_SINK_DIR: sinkDir,
        COERE_SCREENSHOTS: "1",
        // Thin v4 as it ships (docs/launch.md): the front door, the service credential, the web Console everywhere.
        ...(cloudProxy ? { COERE_CLOUD_ORIGIN: `http://127.0.0.1:${cloudProxy.port}` } : {}),
        COERE_SERVICE_SECRET: serviceSecret,
        // In process, apps/cloud reads its own variables from the site's environment, as on the one Vercel project.
        ...(inProcess ? { COERE_SITE_URL: site, COERE_CLOUD_TICK_SECRET: tickSecret, COERE_CLOUD_TICK_URL: `${site}/api/v1/cloud/build/tick` } : {}),
        COERE_EXTENSION_IDS: extensionId,
        COERE_WEB_CONSOLE: "1",
        // The proxies need a key to send; the fakes take their own in its place.
        ANTHROPIC_API_KEY: "sk-ant-walkthrough-0000",
        JEV_API_KEY: "ts-walkthrough-0000",
        NODE_OPTIONS: `--import ${REDIRECT}`,
        COERE_E2E_HOSTS: JSON.stringify({ "api.anthropic.com": `http://127.0.0.1:${upstream.claude}`, "api.typesafe.ai": `http://127.0.0.1:${upstream.jev}` }),
      },
    });
    stopping.push(() => next.stop());
    const proxy = await startHostProxy(sitePort);
    stopping.push(() => proxy.close());
    // Chrome reaches the proxy through a relay the walkthrough can shut (offline) and reopen.
    const gate = await startGate(proxy.port);
    stopping.push(() => gate.close());

    const { startRawSites } = await import(join(coereV2, "tests/e2e/helpers/raw/sites.ts"));
    const { bundleFakeEditors, fakeBundlesExist } = await import(join(coereV2, "tests/fake-sites/bundle.ts"));
    if (!fakeBundlesExist()) await bundleFakeEditors();
    const sites = await startRawSites({ data, platforms, latencyMs: 0 });
    stopping.push(() => sites.close());

    /** What pg_cron does each minute on a live project: the tick with no body, through the front door. */
    const tick = async (body = {}) => {
      const res = await fetch(`${site}/api/v1/cloud/build/tick`, { method: "POST", headers: { authorization: `Bearer ${tickSecret}`, "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json().catch(() => null) };
    };

    return { fake, world, upstream, cloud, cloudProxy, next, proxy, gate, sites, sinkDir, site, tick, stop };
  } catch (e) {
    await stop();
    throw e;
  }
}
