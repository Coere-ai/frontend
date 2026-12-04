import assert from "node:assert/strict";
import { test } from "node:test";

import { claimedCell, filterInvites, inviteSummary, inviteSummaryLine, isClaimed, toInviteRows } from "./invite-rows";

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

test("the summary counts made, opened, claimed, and opened but not claimed", () => {
  const s = inviteSummary(rows);
  assert.deepEqual(s, { made: 6, opened: 4, claimed: 3, openNotClaimed: 2 });
  assert.equal(inviteSummaryLine(s), "6 invites made, 4 opened, 3 claimed, 2 opened but not claimed.");
  assert.equal(inviteSummaryLine(inviteSummary([])), "0 invites made, 0 opened, 0 claimed, 0 opened but not claimed.");
  assert.equal(inviteSummaryLine(inviteSummary(rows.slice(0, 1))), "1 invite made, 1 opened, 1 claimed, 0 opened but not claimed.");
});

test("the filters: claimed, not claimed while the link works, and expired or revoked", () => {
  const ids = (f: Parameters<typeof filterInvites>[1]) => filterInvites(rows, f).map((r) => r.id);
  assert.deepEqual(ids("all"), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(ids("claimed"), [1, 5, 6]);
  assert.deepEqual(ids("unclaimed"), [2, 3]);
  assert.deepEqual(ids("ended"), [4, 5]);
});

test("the terminal's claimed cell names the first account and how many more", () => {
  const day = (iso: string) => iso.slice(0, 10);
  assert.deepEqual(rows.map((r) => claimedCell(r, day)), ["maya 2026-12-02", "no", "no", "no", "lea 2026-12-02", "a deleted account 2026-12-02 +1"]);
});
