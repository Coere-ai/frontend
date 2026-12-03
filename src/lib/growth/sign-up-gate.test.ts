import assert from "node:assert/strict";
import { test } from "node:test";

import { installFromNext, resolveInstall, type InstallState } from "./sign-up-gate";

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
