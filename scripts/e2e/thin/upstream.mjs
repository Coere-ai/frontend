// The last hop of the site's Claude and Jev proxies in the thin v4
// walkthrough: coere-v2's fake Claude and fake Jev over plain http on
// localhost, which redirect.mjs points api.anthropic.com and
// api.typesafe.ai at. The fakes read each chat with their own rules, so
// what a build finds comes from the made up chats. Runs under tsx, since it
// loads coere-v2's TypeScript source:
//
//   npx tsx scripts/e2e/thin/upstream.mjs <coere-v2 dir>
//
// It prints "ports <claude> <jev>" once both listen. A line "delay <ms>" on
// its input makes each Sonnet answer wait that long, so a build stays
// running while the walkthrough changes Settings; it stops when its input
// closes. Counts are kept, never a body.

import { createServer } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline";

const coereV2 = process.argv[2];
const src = (p) => import(join(coereV2, p));
const { createFakeClaude } = await src("tests/fake-claude/server.ts");
const { loadScenarios } = await src("tests/fake-claude/scenarios/index.ts");
const { FAKE_KEY } = await src("tests/fake-claude/rules.ts");
const { createFakeJev } = await src("tests/fake-jev/server.ts");
const { loadScenarios: loadJev } = await src("tests/fake-jev/scenarios/index.ts");
const { FAKE_JEV_KEY } = await src("tests/fake-jev/handler.ts");
const claude = createFakeClaude({ scenarios: await loadScenarios(), now: Date.now });
const jev = createFakeJev({ scenarios: await loadJev(), now: Date.now });

let sonnetDelay = 0;
const counts = { claude: 0, jev: 0 };
const KEPT = ["content-type", "request-id", "retry-after", "x-should-retry"];

async function body(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function answer(res, r) {
  const out = {};
  for (const name of KEPT) {
    const v = r.headers.get(name);
    if (v !== null) out[name] = v;
  }
  res.writeHead(r.status, out);
  res.end(Buffer.from(await r.arrayBuffer()));
}

const claudeServer = createServer(async (req, res) => {
  const text = await body(req);
  counts.claude += 1;
  const headers = { "x-api-key": FAKE_KEY, "anthropic-version": req.headers["anthropic-version"] ?? "2023-06-01" };
  for (const name of ["content-type", "anthropic-beta"]) if (req.headers[name]) headers[name] = req.headers[name];
  const model = /"model"\s*:\s*"([^"]+)"/.exec(text)?.[1] ?? "";
  if (req.method === "POST" && sonnetDelay > 0 && model.includes("sonnet")) await new Promise((r) => setTimeout(r, sonnetDelay));
  const r = await claude.fetch(`https://api.anthropic.com${req.url}`, { method: req.method, headers, body: req.method === "GET" || req.method === "DELETE" ? undefined : text });
  await answer(res, r);
});

const jevServer = createServer(async (req, res) => {
  const text = await body(req);
  counts.jev += 1;
  const r = await jev.fetch(`https://api.typesafe.ai${req.url}`, {
    method: req.method,
    headers: { authorization: `Bearer ${FAKE_JEV_KEY}`, "content-type": req.headers["content-type"] ?? "application/json" },
    body: req.method === "GET" ? undefined : text,
  });
  await answer(res, r);
});

const listen = (s) => new Promise((resolve) => s.listen(0, "127.0.0.1", () => resolve(s.address().port)));
const [claudePort, jevPort] = await Promise.all([listen(claudeServer), listen(jevServer)]);
console.log(`ports ${claudePort} ${jevPort}`);

const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const m = /^delay (\d+)$/.exec(line.trim());
  if (m) sonnetDelay = Number(m[1]);
  if (line.trim() === "counts") console.log(`counts ${counts.claude} ${counts.jev}`);
});
lines.on("close", () => process.exit(0));
