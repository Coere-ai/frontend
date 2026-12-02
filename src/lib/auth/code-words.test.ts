import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { codeRefusal, maskEmail, sendRefusal } from "./code-words";
import { isPlaceholderEmail, ownEmailProblem } from "./identity";

describe("the email steps' words", () => {
  it("mask an address enough to know the inbox", () => {
    assert.equal(maskEmail("maya@fernhill.co"), "ma***@fernhill.co");
    assert.equal(maskEmail("m@fernhill.co"), "m***@fernhill.co");
    assert.equal(maskEmail("jo@x.io"), "j***@x.io");
    assert.equal(maskEmail("nonsense"), "your email");
  });

  it("say how long to wait for a new code", () => {
    assert.match(sendRefusal({ ok: false, reason: "wait", seconds: 42 }), /42 seconds/);
    assert.match(sendRefusal({ ok: false, reason: "wait", seconds: 1 }), /1 second\./);
    assert.match(sendRefusal({ ok: false, reason: "not_set_up" }), /not set up/);
  });

  it("tell a wrong code from a spent or old one", () => {
    assert.match(codeRefusal("wrong"), /wrong/);
    assert.match(codeRefusal("spent"), /Send a new one/);
    assert.match(codeRefusal("expired"), /run out/);
  });
});

describe("own email", () => {
  it("refuses a placeholder address and anything that is not an address", () => {
    assert.equal(isPlaceholderEmail("ada_l@users.coere.ai"), true);
    assert.equal(isPlaceholderEmail("ada@coere.ai"), false);
    assert.equal(ownEmailProblem("ada_l@USERS.coere.ai"), "Use your own email.");
    assert.equal(ownEmailProblem(""), "Enter your email.");
    assert.match(ownEmailProblem("ada") ?? "", /whole email/);
    assert.equal(ownEmailProblem(" Ada@Fernhill.co "), null);
  });
});
