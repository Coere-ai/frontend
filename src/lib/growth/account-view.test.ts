import assert from "node:assert/strict";
import { test } from "node:test";

import { creditDollars, planLine, readAccountView, referralLink } from "./account-view-core";

test("the account view reads growth_account_view's answer", () => {
  const v = readAccountView({ code: "abcd2345", invited: 4, joined: "2", qualified: 1, earnedMicros: "5000000", creditMicros: 7000000, rewardsThisMonth: 1, planId: "premium", planName: "Premium", grant: { planId: "premium", endsAt: null, forever: true } });
  assert.deepEqual(v, { code: "abcd2345", invited: 4, joined: 2, qualified: 1, earnedMicros: 5_000_000, creditMicros: 7_000_000, rewardsThisMonth: 1, planId: "premium", planName: "Premium", grant: { planId: "premium", endsAt: null, forever: true } });
  assert.equal(readAccountView({ creditMicros: 2000000 })?.earnedMicros, 0, "an answer from before earnedMicros reads as nothing earned");
  assert.equal(readAccountView(null), null);
});

test("the plan line", () => {
  assert.equal(planLine({ planId: "premium", planName: "Premium", grant: { planId: "premium", endsAt: null, forever: true } }), "Coere Premium, free for good.");
  assert.equal(planLine({ planId: "premium", planName: "Premium", grant: { planId: "premium", endsAt: "2027-04-01T00:00:00+00:00", forever: false } }), "Coere Premium, free until March 31, 2027.");
  assert.equal(planLine({ planId: "free", planName: "Free", grant: null }), "Free");
  assert.equal(planLine({ planId: "ultra", planName: "Ultra", grant: null }), "Ultra");
});

test("credit and the link", () => {
  assert.equal(creditDollars(5_000_000), "$5");
  assert.equal(creditDollars(12_500_000), "$12.50");
  assert.equal(creditDollars(0), "$0");
  assert.equal(referralLink("abcd2345"), "https://www.coere.ai/r/abcd2345");
});
