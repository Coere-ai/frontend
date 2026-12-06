import assert from "node:assert/strict";
import { describe, it, test } from "node:test";

import { carriedInstall, helloAddress, installFromNext, mayAskHello, refusalCopy, resolveInstall, signUpPass, type InstallState } from "./sign-up-gate";

const NOW = Date.UTC(2026, 11, 3, 12);
const idAt = (ms: number) => {
  const hex = ms.toString(16).padStart(12, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7d3e-9b1a-4f0c2d8e6a15`;
};
const FRESH = idAt(NOW - 60_000);
const OLD = idAt(NOW - 3 * 86_400_000);
const state = (s: InstallState) => async () => s;
const connect = (i: string) => `/connect?ext=${"a".repeat(32)}&state=${"s".repeat(22)}&challenge=${"c".repeat(43)}&v=1.2.0&i=${i}`;

test("every row of the gate", async () => {
  assert.deepEqual(await resolveInstall({ query: null, next: "/dashboard", now: NOW, state: state("known") }), { ok: false, why: "no_install" });
  assert.deepEqual(await resolveInstall({ query: "nope", next: null, now: NOW, state: state("known") }), { ok: false, why: "malformed" });
  assert.deepEqual(await resolveInstall({ query: OLD, next: null, now: NOW, state: state("known") }), { ok: true, id: OLD });
  assert.deepEqual(await resolveInstall({ query: FRESH, next: null, now: NOW, state: state("uninstalled") }), { ok: false, why: "uninstalled" });
  assert.deepEqual(await resolveInstall({ query: FRESH, next: null, now: NOW, state: state("unknown") }), { ok: true, id: FRESH, fresh: true });
  assert.deepEqual(await resolveInstall({ query: OLD, next: null, now: NOW, state: state("unknown") }), { ok: false, why: "stale" });
  assert.deepEqual(await resolveInstall({ query: OLD, next: null, now: NOW, state: state("error") }), { ok: true, id: OLD });
  assert.deepEqual(
    await resolveInstall({ query: OLD, next: null, now: NOW, state: () => Promise.reject(new Error("down")) }),
    { ok: true, id: OLD },
    "a database that throws never locks sign up out",
  );
});

test("the id may ride inside a /connect next", async () => {
  assert.equal(installFromNext(connect(FRESH)), FRESH);
  assert.deepEqual(await resolveInstall({ query: null, next: connect(FRESH), now: NOW, state: state("unknown") }), { ok: true, id: FRESH, fresh: true });
  assert.deepEqual(await resolveInstall({ query: "", next: connect(FRESH), now: NOW, state: state("unknown") }), { ok: true, id: FRESH, fresh: true });
});

test("a next to another path, or another site, is ignored", async () => {
  assert.equal(installFromNext(`/account?i=${FRESH}`), null);
  assert.equal(installFromNext(`https://elsewhere.example/connect?i=${FRESH}`), null);
  assert.equal(installFromNext(`//elsewhere.example/connect?i=${FRESH}`), null);
  assert.deepEqual(await resolveInstall({ query: null, next: `/account?i=${FRESH}`, now: NOW, state: state("known") }), { ok: false, why: "no_install" });
});

test("?i= wins over the one inside next", async () => {
  assert.deepEqual(await resolveInstall({ query: OLD, next: connect(FRESH), now: NOW, state: async (id) => (id === OLD ? "known" : "unknown") }), { ok: true, id: OLD });
});

test("a refused visit asks the extension once, never again on the visit that answer led to", () => {
  const refused = { ok: false as const, why: "stale" as const };
  assert.equal(mayAskHello(refused, {}), true);
  assert.equal(mayAskHello({ ok: false, why: "no_install" }, { h: "0" }), true);
  assert.equal(mayAskHello(refused, { h: "1" }), false);
  assert.equal(mayAskHello({ ok: true, id: FRESH }, {}), false);
  assert.equal(helloAddress(OLD, "/connect?a=1&i=x"), `/sign-up?i=${OLD}&h=1&next=%2Fconnect%3Fa%3D1%26i%3Dx`);
});

test("a fast clock passes the gate, a stale id gets a clear line and a way forward", async () => {
  const ahead = idAt(NOW + 15 * 60_000);
  assert.deepEqual(await resolveInstall({ query: ahead, next: null, now: NOW, state: state("unknown") }), { ok: true, id: ahead, fresh: true });
  assert.equal(carriedInstall(null, connect(OLD)), OLD);
  assert.equal(carriedInstall("", null), null);
  assert.match(refusalCopy("stale").lede, /press Sign in/);
  assert.match(refusalCopy("stale").lede, /add Coere to Chrome again/);
  assert.match(refusalCopy("uninstalled").title, /again/);
  assert.equal(refusalCopy("no_install").title, "Install Coere first");
  for (const why of ["no_install", "malformed", "stale", "uninstalled"] as const) assert.doesNotMatch(JSON.stringify(refusalCopy(why)), /[–—]/);
});

describe("signUpPass", () => {
  const ok = { ok: true, id: "0193a9a2-7c41-7d3e-9b1a-4f0c2d8e6a15" } as const;
  const no = { ok: false, why: "no_install" } as const;
  it("lets an installed Coere, a live invite or an admin's grant through, and nothing else", () => {
    assert.equal(signUpPass({ install: ok, invite: null, approved: false }), "install");
    assert.equal(signUpPass({ install: no, invite: "live", approved: false }), "invite");
    assert.equal(signUpPass({ install: no, invite: null, approved: true }), "approved");
    for (const invite of [null, "expired", "revoked", "used_up", "unknown", "missing"]) assert.equal(signUpPass({ install: no, invite, approved: false }), null, String(invite));
  });
});
