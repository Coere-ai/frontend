import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { checkAddress, deliveredShare, emailKindLabel, emailStatusLabel, summarizeEmail } from "./email-view";

describe("the Email page's sums", () => {
  const rows = [
    { day: "2026-11-30", kind: "sign_up_code", status: "delivered", messages: 12 },
    { day: "2026-11-30", kind: "sign_up_code", status: "bounced", messages: 1 },
    { day: "2026-12-01", kind: "sign_in_code", status: "sent", messages: 3 },
    { day: "2026-12-01", kind: "reset_code", status: "failed", messages: 2 },
    { day: "2026-12-01", kind: "sign_up_code", status: "complained", messages: 1 },
  ];

  it("add up every status", () => {
    assert.deepEqual(summarizeEmail(rows).totals, { all: 19, delivered: 12, onTheWay: 3, bounced: 1, complained: 1, failed: 2 });
  });

  it("add up each kind, largest first, with its problems", () => {
    assert.deepEqual(summarizeEmail(rows).byKind.map((k) => [k.label, k.all, k.delivered, k.problems]), [
      ["Sign up code", 14, 12, 2],
      ["New device code", 3, 0, 0],
      ["Password reset code", 2, 0, 2],
    ]);
  });

  it("add up each day in order", () => {
    assert.deepEqual(summarizeEmail(rows).byDay, [
      { day: "2026-11-30", all: 13, problems: 1 },
      { day: "2026-12-01", all: 6, problems: 3 },
    ]);
  });

  it("give the delivered share of the emails with an answer", () => {
    assert.equal(deliveredShare(summarizeEmail(rows).totals), 75);
    assert.equal(deliveredShare(summarizeEmail([]).totals), null);
  });

  it("label every kind and status, and a later one plainly", () => {
    assert.equal(emailKindLabel("already_registered"), "Already has an account");
    assert.equal(emailKindLabel("weekly_note"), "weekly note");
    assert.equal(emailStatusLabel("complained"), "Marked as spam");
  });

  it("take one whole address for the check email", () => {
    assert.equal(checkAddress(" Owner@Coere.ai "), "owner@coere.ai");
    assert.equal(checkAddress("a@b.co, c@d.co"), null);
    assert.equal(checkAddress("Name <a@b.co>"), null);
    assert.equal(checkAddress("nope"), null);
  });
});
