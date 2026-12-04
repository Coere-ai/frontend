import assert from "node:assert/strict";
import { createRequire, register } from "node:module";
import { before, describe, it } from "node:test";

// The deleteAccount server action, run as it runs on the server, with two
// stand ins: `server-only` loads as an empty module, and next/headers'
// cookies() hands back the cookie this test sets. Without the admin session
// it refuses before anything else; the database is not configured, so
// reaching it would fail loudly.

const local = createRequire(`${process.cwd()}/package.json`);
const serverOnly = local.resolve("server-only");
local.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;
const nextHeaders = local.resolve("next/headers");
local.cache[nextHeaders] = {
  id: nextHeaders,
  filename: nextHeaders,
  loaded: true,
  exports: {
    cookies: async () => ({ get: (n: string) => (n === "coere_stats" && globalThis.__deleteCookie ? { name: n, value: globalThis.__deleteCookie } : undefined) }),
    headers: async () => new Headers(),
  },
} as unknown as NodeJS.Module;

const COOKIES = `export async function cookies() { const v = globalThis.__deleteCookie; return { get: (n) => (n === "coere_stats" && v ? { name: n, value: v } : undefined) }; }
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
  var __deleteCookie: string | undefined;
}

const ID = "6f1d7a52-1c1e-4f0b-9a55-0b8d7c0e5a11";

describe("deleteAccount, the admin server action", () => {
  let deleteAccount: (input: { userId: string; confirm: string }) => Promise<{ ok: boolean; error?: string }>;

  before(async () => {
    process.env.USER = "operator";
    process.env.PASSWORD = "a long and careful password";
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    ({ deleteAccount } = await import("@/app/(app)/admin/users/actions"));
  });

  for (const cookie of [undefined, "forged.value", "e30.AAAA"]) {
    it(`refuses without the admin session (${cookie ?? "no cookie"})`, async () => {
      globalThis.__deleteCookie = cookie;
      const r = await deleteAccount({ userId: ID, confirm: "maya" });
      assert.deepEqual(r, { ok: false, error: "You were signed out. Reload the page to sign in again." });
    });
  }

  it("with the session it gets past the gate and stops at the unconfigured database", async () => {
    const { issueSessionToken } = await import("@/lib/auth/session-token");
    globalThis.__deleteCookie = issueSessionToken();
    const r = await deleteAccount({ userId: ID, confirm: "maya" });
    assert.deepEqual(r, { ok: false, error: "Storage is not configured." });
    globalThis.__deleteCookie = undefined;
  });
});
