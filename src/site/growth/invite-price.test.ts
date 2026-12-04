import assert from "node:assert/strict";
import { test } from "node:test";

import { allMessages } from "@/site/i18n/messages/all";
import { locales } from "@/site/i18n/locales";

import { invitePrice, usd } from "./invite-price";

test("the price stays in US dollars, written as each language writes it", () => {
  assert.equal(usd(10, "en"), "$10");
  assert.equal(usd(0, "en"), "$0");
  for (const l of locales) {
    const s = usd(10, l);
    assert.match(s, /10/, l);
    assert.match(s, /\$/, l);
    assert.doesNotMatch(s, /[.,]00/, `${l}: no cents`);
  }
});

test("every language says the struck price, the free price, and both for a screen reader", () => {
  assert.deepEqual(invitePrice("en", allMessages.en.invite), { was: "$10 a month", now: "$0", spoken: "Was $10 a month, now $0." });
  for (const l of locales) {
    const p = invitePrice(l, allMessages[l].invite);
    assert.ok(p.was.includes(usd(10, l)) && !p.was.includes("{"), l);
    assert.ok(p.spoken.includes(usd(10, l)) && p.spoken.includes(usd(0, l)) && !p.spoken.includes("{"), l);
  }
});
