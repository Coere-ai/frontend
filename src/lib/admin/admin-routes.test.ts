import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire, register } from "node:module";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { before, describe, it } from "node:test";

// Every route under src/app/api/admin, found by walking the folder, so a new
// route cannot be missed. Each one must answer a bare 404 to a caller
// without the admin session, and must never reach the database first. The
// routes run as they do on the server, with two stand ins: `server-only`
// loads as an empty module, and next/headers' cookies() hands back the
// cookie this test sets, since there is no request around it here.

const local = createRequire(`${process.cwd()}/package.json`);
const serverOnly = local.resolve("server-only");
local.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;
const nextHeaders = local.resolve("next/headers");
const cookieJar = {
  cookies: async () => {
    const v = globalThis.__adminCookie;
    return { get: (n: string) => (n === "coere_stats" && v ? { name: n, value: v } : undefined) };
  },
  headers: async () => new Headers(),
};
local.cache[nextHeaders] = { id: nextHeaders, filename: nextHeaders, loaded: true, exports: cookieJar } as unknown as NodeJS.Module;

const COOKIES = `export async function cookies() { const v = globalThis.__adminCookie; return { get: (n) => (n === "coere_stats" && v ? { name: n, value: v } : undefined) }; }
export async function headers() { return new Headers(); }`;
register(
  `data:text/javascript,${encodeURIComponent(
    `export async function resolve(s, c, next) {
      if (s === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
      if (s === "next/headers" || s === "next/headers.js") return { url: "data:text/javascript," + encodeURIComponent(${JSON.stringify(COOKIES)}), shortCircuit: true };
      return next(s, c);
    }`,
  )}`,
);

declare global {
  var __adminCookie: string | undefined;
}

const ROOT = join(process.cwd(), "src/app/api/admin");
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const ID = "0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f";

function routes(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routes(path);
    return name === "route.ts" ? [path] : [];
  });
}

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

async function call(file: string, method: string, fn: Handler): Promise<Response> {
  const path = relative(ROOT, file).replace(/\/route\.ts$/, "").replace(/\[id\]/g, ID);
  const req = new Request(`https://www.coere.ai/api/admin/${path}?range=30d&tz=UTC&table=days&list=all`, {
    method,
    ...(method === "GET" ? {} : { body: "{}", headers: { "content-type": "application/json" } }),
  });
  return fn(req, { params: Promise.resolve({ id: ID }) });
}

const FILES = routes(ROOT);

describe("every admin route needs the admin session", () => {
  const handlers: { file: string; method: string; fn: Handler }[] = [];

  before(async () => {
    // Sign in is configured, so a session could be real; the database is not, so reaching it would fail loudly.
    process.env.USER = "operator";
    process.env.PASSWORD = "a long and careful password";
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    for (const file of FILES) {
      const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
      for (const m of METHODS) if (typeof mod[m] === "function") handlers.push({ file, method: m, fn: mod[m] as Handler });
    }
  });

  it("finds the routes, the new activity ones included", () => {
    const names = FILES.map((f) => relative(ROOT, f));
    assert.ok(names.length >= 19, `only ${names.length} routes`);
    for (const r of ["activity/route.ts", "activity/csv/route.ts", "statistics/route.ts", "users/route.ts", "users/[id]/route.ts"]) assert.ok(names.includes(r), r);
    assert.ok(handlers.length >= FILES.length, "every route exports a handler");
  });

  for (const cookie of [undefined, "forged.value", "e30.AAAA"]) {
    it(`answers 404 with ${cookie ? `the cookie ${cookie}` : "no cookie"}`, async () => {
      globalThis.__adminCookie = cookie;
      for (const h of handlers) {
        const res = await call(h.file, h.method, h.fn);
        assert.equal(res.status, 404, `${h.method} ${relative(ROOT, h.file)}`);
        assert.equal(res.headers.get("cache-control"), "no-store");
        assert.equal(await res.text(), "Not found");
      }
    });
  }

  it("with a real session the same routes get past the gate (so the 404s above are the gate)", async () => {
    const { issueSessionToken } = await import("@/lib/auth/session-token");
    globalThis.__adminCookie = issueSessionToken();
    for (const h of handlers.filter((x) => x.method === "GET")) {
      const res = await call(h.file, h.method, h.fn);
      // Past the gate, an unconfigured database answers 503 (a bad id still answers 404 only where an id is read).
      assert.notEqual(res.status, 404, `${h.method} ${relative(ROOT, h.file)}`);
    }
    globalThis.__adminCookie = undefined;
  });
});

describe("the activity loaders read no table a row per account", () => {
  // The Statistics and Users loaders once read every user_totals and profiles row each minute (admin/A1, admin/A2).
  for (const file of ["src/lib/admin/statistics.ts", "src/lib/admin/users.ts"]) {
    it(file, () => {
      const src = readFileSync(join(process.cwd(), file), "utf8");
      const reads = [...src.matchAll(/readAll<[^>]*>\(\(a, b\) =>\s*db\.from\("([a-z_]+)"\)/g)].map((m) => m[1]);
      assert.deepEqual(
        reads.filter((t) => t === "user_totals" || t === "profiles"),
        [],
      );
      // Reads of those tables name the page's ids, a count, or the top ten.
      for (const m of src.matchAll(/from\("(user_totals|profiles)"\)([^;]*)/g)) assert.match(m[2]!, /\.in\(|count: "exact"|\.limit\(|\.eq\("id"/, m[0].slice(0, 80));
    });
  }
});

describe("the Statistics poll reads one row a bucket for storage", () => {
  // admin_storage_usage() answers a row for every account's folder; Statistics needs only the bucket's size (c-au-1).
  it("src/lib/admin/statistics.ts", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/admin/statistics.ts"), "utf8");
    assert.match(src, /rpc\("admin_storage_totals"\)/);
    const perFolder = src.split("\n").filter((l) => /readStorageUsage\(\)|admin_storage_usage/.test(l) && !/^\s*(\*|\/\/)/.test(l));
    // Only the fallback from before the migration may read it.
    assert.deepEqual(perFolder.map((l) => /isMissing\(/.test(l)), [true]);
  });
});

describe("the Database and Cost polls read one row a bucket for storage", () => {
  // admin_storage_usage() groups every object in the memory bucket by folder; a minute poll must not run it.
  const code = (file: string) =>
    readFileSync(join(process.cwd(), file), "utf8")
      .split("\n")
      .filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l))
      .join("\n");

  it("src/lib/admin/cost-load.ts reads the bucket totals", () => {
    const src = code("src/lib/admin/cost-load.ts");
    assert.match(src, /readStorageTotals\(\)/);
    assert.doesNotMatch(src, /readStorageUsage|admin_storage_usage/);
  });

  it("src/lib/admin/database.ts reads the bucket totals for the polled payload and the folders on their own", () => {
    const src = code("src/lib/admin/database.ts");
    const polled = src.slice(src.indexOf("export async function loadDatabase"), src.indexOf("export async function loadFolders"));
    assert.ok(polled.length > 0, "loadDatabase comes before loadFolders");
    assert.match(polled, /readStorageTotals\(\)/);
    assert.doesNotMatch(polled, /readStorageUsage|admin_storage_usage/);
    assert.match(src.slice(src.indexOf("export async function loadFolders")), /readStorageUsage\(\)/);
  });

  it("src/lib/admin/storage-usage.ts reads admin_storage_totals and falls back only before the migration", () => {
    const src = code("src/lib/admin/storage-usage.ts");
    const totals = src.slice(src.indexOf("export async function readStorageTotals"));
    assert.match(totals, /rpc\("admin_storage_totals"\)/);
    const perFolder = totals.split("\n").filter((l) => /readStorageUsage\(\)|admin_storage_usage/.test(l));
    assert.deepEqual(perFolder.map((l) => /isMissing\(/.test(l)), [true]);
  });

  it("src/admin/database/database-panel.tsx never polls the folders", () => {
    const src = code("src/admin/database/database-panel.tsx");
    assert.match(src, /useAdminData<FoldersPayload>\("\/api\/admin\/database\/folders", \{ poll: false \}\)/);
  });
});

describe("a person who does not share usage statistics has no activity read", () => {
  it("src/lib/admin/user-detail.ts calls the admin_user_* readers only while they share", () => {
    const src = readFileSync(join(process.cwd(), "src/lib/admin/user-detail.ts"), "utf8");
    const gated = src.match(/shareUsage\s*\?\s*await Promise\.all\(\[([\s\S]*?)\]\)\s*:\s*\[none, none, none\]/)?.[1] ?? "";
    for (const f of ["admin_user_days", "admin_user_breakdown"]) {
      assert.match(gated, new RegExp(`"${f}"`), f);
      assert.equal(src.match(new RegExp(`"${f}"`, "g"))?.length, 1, `${f} is called only in the gated read`);
    }
    assert.match(gated, /peakIn\(tz\)/);
    assert.match(src, /if \(shareUsage && peak\?\.error\?\.code === "22023"/);
  });
});
