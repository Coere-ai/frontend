import assert from "node:assert/strict";
import { createRequire, register } from "node:module";
import { before, describe, it } from "node:test";

// Every server action of the Requests tabs, run as it runs on the server,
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
    cookies: async () => ({ get: (n: string) => (n === "coere_stats" && globalThis.__requestsCookie ? { name: n, value: globalThis.__requestsCookie } : undefined) }),
    headers: async () => new Headers(),
  },
} as unknown as NodeJS.Module;

const COOKIES = `export async function cookies() { const v = globalThis.__requestsCookie; return { get: (n) => (n === "coere_stats" && v ? { name: n, value: v } : undefined) }; }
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
  var __requestsCookie: string | undefined;
}

type Result = { ok: boolean; error?: string };
const SIGNED_OUT = { ok: false, error: "You were signed out. Reload the page to sign in again." };

describe("the Requests tabs' server actions", () => {
  let calls: Array<[string, () => Promise<Result>]> = [];

  before(async () => {
    process.env.USER = "operator";
    process.env.PASSWORD = "a long and careful password";
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    const inbox = await import("@/app/(app)/admin/inbox/actions");
    const access = await import("@/app/(app)/admin/access/actions");
    const hiring = await import("@/app/(app)/admin/hiring/actions");
    calls = [
      ["setContactStatus", () => inbox.setContactStatus(1, "read")],
      ["approveAccess", () => access.approveAccess([1], { via: "panel" })],
      ["declineAccess", () => access.declineAccess([1], { email: true })],
      ["setApplicationStatus", () => hiring.setApplicationStatus(1, "interview")],
      ["saveApplicationNotes", () => hiring.saveApplicationNotes(1, "Strong portfolio")],
      ["deleteApplication", () => hiring.deleteApplication(1)],
    ];
  });

  for (const cookie of [undefined, "forged.value", "e30.AAAA"]) {
    it(`each refuses without the admin session (${cookie ?? "no cookie"})`, async () => {
      globalThis.__requestsCookie = cookie;
      for (const [name, call] of calls) assert.deepEqual(await call(), SIGNED_OUT, name);
    });
  }

  it("with the session each gets past the gate and stops at the unconfigured database", async () => {
    const { issueSessionToken } = await import("@/lib/auth/session-token");
    globalThis.__requestsCookie = issueSessionToken();
    for (const [name, call] of calls) assert.deepEqual(await call(), { ok: false, error: "Storage is not configured." }, name);
    globalThis.__requestsCookie = undefined;
  });
});
