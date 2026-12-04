import assert from "node:assert/strict";
import { test } from "node:test";

import { claimedCell, inviteDot, isClaimed, linkLine, orderInvites, toInviteRows } from "./invite-rows";

const at = "2026-12-02T10:00:00.000Z";
const rows = toInviteRows([
  // Opened and claimed by a sign up.
  { id: 1, code: "A".repeat(22), name: "Maya", status: "redeemed", opens: 3, uses: 1, max_uses: 1, redemptions: [{ userId: "u1", username: "maya", at, via: "sign_up" }] },
  // Opened, not claimed, still live.
  { id: 2, code: "B".repeat(22), name: "Sam", status: "opened", opens: 1, uses: 0, max_uses: 1, redemptions: [] },
  // Never opened, live.
  { id: 3, code: "C".repeat(22), name: "Ines", status: "created", opens: 0, uses: 0, max_uses: 1, redemptions: [] },
  // Opened, then expired unclaimed.
  { id: 4, code: "D".repeat(22), name: "Tom", status: "expired", opens: 2, uses: 0, max_uses: 1, redemptions: [] },
  // Given by an admin without an open, then revoked: still claimed.
  { id: 5, code: "E".repeat(22), name: "Lea", status: "revoked", opens: 0, uses: 1, max_uses: 2, redemptions: [{ userId: "u5", username: "lea", at, via: "admin" }] },
  // Every use taken by two accounts, one since deleted.
  { id: 6, code: "F".repeat(22), name: "Team", status: "used_up", opens: 4, uses: 2, max_uses: 2, redemptions: [{ userId: null, username: null, at, via: "sign_up" }, { userId: "u6", username: "kai", at, via: "sign_up" }] },
]);

test("claimed means an account holds the invite, by sign up or given by an admin", () => {
  assert.deepEqual(rows.map(isClaimed), [true, false, false, false, true, true]);
});

test("the dot: red not opened, green opened, green with Joined, grey with Expired or Revoked", () => {
  const dot = (status: string, opens: number, joined = false) =>
    inviteDot(toInviteRows([{ id: 9, code: "G".repeat(22), name: "X", status, opens, redemptions: joined ? [{ userId: "u9", username: "x", at, via: "sign_up" }] : [] }])[0]!);
  assert.deepEqual(dot("created", 0), { tone: "red", label: "Not opened", word: null });
  assert.deepEqual(dot("opened", 2), { tone: "green", label: "Opened", word: null });
  assert.deepEqual(dot("redeemed", 1, true), { tone: "green", label: "Opened", word: "Joined" });
  assert.deepEqual(dot("expired", 2), { tone: "grey", label: null, word: "Expired" });
  assert.deepEqual(dot("revoked", 0), { tone: "grey", label: null, word: "Revoked" });
  // Joined stays once the person is in, even after the link ended or was given without an open.
  assert.deepEqual(rows.map((r) => inviteDot(r).word), ["Joined", null, null, "Expired", "Joined", "Joined"]);
});

test("the list is newest first, with the grey ones under the rest", () => {
  const dated = rows.map((r, i) => ({ ...r, createdAt: `2026-11-0${i + 1}T10:00:00.000Z` }));
  assert.deepEqual(orderInvites(dated).map((r) => r.id), [6, 5, 3, 2, 1, 4]);
});

test("the details' link line says until when it works or how it ended", () => {
  const day = (iso: string) => iso.slice(0, 10);
  const base = { expiresAt: "2027-01-02T00:00:00.000Z", revokedAt: null, uses: 0, maxUses: 1 };
  assert.equal(linkLine({ ...base, status: "opened" }, day), "Works until 2027-01-02");
  assert.equal(linkLine({ ...base, status: "expired" }, day), "Expired 2027-01-02");
  assert.equal(linkLine({ ...base, status: "revoked", revokedAt: at }, day), "Revoked 2026-12-02");
  assert.equal(linkLine({ ...base, status: "redeemed", uses: 1 }, day), "Used");
  assert.equal(linkLine({ ...base, status: "redeemed", uses: 1, maxUses: 3 }, day), "Works until 2027-01-02");
  assert.equal(linkLine({ ...base, status: "used_up", uses: 2, maxUses: 2 }, day), "Every use taken");
});

test("the terminal's claimed cell names the first account and how many more", () => {
  const day = (iso: string) => iso.slice(0, 10);
  assert.deepEqual(rows.map((r) => claimedCell(r, day)), ["maya 2026-12-02", "no", "no", "no", "lea 2026-12-02", "a deleted account 2026-12-02 +1"]);
});
