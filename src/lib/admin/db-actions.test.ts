import assert from "node:assert/strict";
import { createRequire, register } from "node:module";
import { before, describe, it } from "node:test";

// The table browser's three server actions, run as they run on the server,
// with two stand ins: `server-only` loads as an empty module, and
// next/headers' cookies() hands back the cookie this test sets. Without the
// admin session each refuses before anything else; with it each gets past
// the gate and stops at the unconfigured database.

const local = createRequire(`${process.cwd()}/package.json`);
const serverOnly = local.resolve("server-only");
local.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;
const nextHeaders = local.resolve("next/headers");
local.cache[nextHeaders] = {
  id: nextHeaders,
  filename: nextHeaders,
  loaded: true,
  exports: {
    cookies: async () => ({ get: (n: string) => (n === "coere_stats" && globalThis.__dbCookie ? { name: n, value: globalThis.__dbCookie } : undefined) }),
    headers: async () => new Headers(),
  },
} as unknown as NodeJS.Module;

const COOKIES = `export async function cookies() { const v = globalThis.__dbCookie; return { get: (n) => (n === "coere_stats" && v ? { name: n, value: v } : undefined) }; }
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
  var __dbCookie: string | undefined;
}

type Result = { ok: boolean; error?: string };
const SIGNED_OUT = { ok: false, error: "You were signed out. Reload the page to sign in again." };

describe("the table browser's server actions", () => {
  let calls: Array<[string, () => Promise<Result>]> = [];

  before(async () => {
    process.env.USER = "operator";
    process.env.PASSWORD = "a long and careful password";
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    const db = await import("@/app/(app)/admin/database/actions");
    const id = "0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f";
    calls = [
      ["updateRow", () => db.updateRow({ table: "devices", key: { id }, changes: { name: "Work laptop" } })],
      ["insertRow", () => db.insertRow({ table: "site_settings", values: { key: "x", value: "1" } })],
      ["deleteRows", () => db.deleteRows({ table: "devices", keys: [{ id }] })],
    ];
  });

  for (const cookie of [undefined, "forged.value", "e30.AAAA"]) {
    it(`each refuses without the admin session (${cookie ?? "no cookie"})`, async () => {
      globalThis.__dbCookie = cookie;
      for (const [name, call] of calls) assert.deepEqual(await call(), SIGNED_OUT, name);
    });
  }

  it("with the session each gets past the gate and stops at the unconfigured database", async () => {
    const { issueSessionToken } = await import("@/lib/auth/session-token");
    globalThis.__dbCookie = issueSessionToken();
    for (const [name, call] of calls) assert.deepEqual(await call(), { ok: false, error: "Storage is not configured." }, name);
    globalThis.__dbCookie = undefined;
  });
});
