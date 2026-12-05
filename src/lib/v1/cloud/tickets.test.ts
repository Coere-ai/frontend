import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { appCookie, newSessionToken, newTicket, readAppCookie, readTicketBody, secretSha, SESSION_TOKEN, TICKET } from "./tickets";

describe("the frame sign in's values", () => {
  it("makes a 128 bit ticket and a 256 bit cookie, new each time, kept as SHA-256", () => {
    assert.match(newTicket(), TICKET);
    assert.match(newSessionToken(), SESSION_TOKEN);
    assert.notEqual(newTicket(), newTicket());
    assert.match(secretSha(newTicket()), /^[0-9a-f]{64}$/);
  });

  it("sets the cookie HttpOnly, Secure, SameSite=None and Partitioned", () => {
    assert.equal(appCookie("v".repeat(43), 100.7), `coere_app=${"v".repeat(43)}; Path=/; Max-Age=100; HttpOnly; Secure; SameSite=None; Partitioned`);
  });

  it("reads the cookie among others, and nothing of the wrong shape", () => {
    const v = "a".repeat(43);
    assert.equal(readAppCookie(`sb=1; coere_app=${v}; x=2`), v);
    assert.equal(readAppCookie("coere_app=short"), null);
    assert.equal(readAppCookie("coere_application=" + v), null);
    assert.equal(readAppCookie(null), null);
  });

  it("reads a ticket body with the ticket and nothing else", () => {
    const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
    assert.equal(readTicketBody(enc({ ticket: "A".repeat(22) })), "A".repeat(22));
    assert.equal(readTicketBody(enc({ ticket: "A".repeat(22), more: 1 })), null);
    assert.equal(readTicketBody(enc({ ticket: "A".repeat(21) })), null);
    assert.equal(readTicketBody(new TextEncoder().encode("{")), null);
  });
});
