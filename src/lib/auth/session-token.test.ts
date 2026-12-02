import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, test } from "node:test";

import { credentialsMatch } from "./credentials";
import { issueSessionToken, verifySessionToken } from "./session-token";

// USER is set by every shell, so each test states both values itself.
beforeEach(() => {
  process.env.USER = "owner";
  process.env.PASSWORD = "correct horse";
  delete process.env.SECURITY_SALT;
  delete process.env.SUPABASE_SECRET_KEY;
});

/** The key before the audit fix: an HMAC of USER and PASSWORD alone, so a cookie let anyone test guesses offline. */
const oldSignature = (token: string) => {
  const key = createHmac("sha256", "coere-statistics-session").update("owner\u0000correct horse").digest();
  return createHmac("sha256", key).update(token.split(".")[0]!).digest("base64url");
};

test("credentials match only when both halves are right", () => {
  assert.equal(credentialsMatch("owner", "correct horse"), true);
  assert.equal(credentialsMatch("owner", "wrong"), false);
  assert.equal(credentialsMatch("someone", "correct horse"), false);
  assert.equal(credentialsMatch("", ""), false);
});

test("nobody signs in when either value is missing", () => {
  delete process.env.PASSWORD;
  assert.equal(credentialsMatch("owner", ""), false);
  assert.equal(credentialsMatch("owner", "\u0000unset"), false);
  process.env.PASSWORD = "correct horse";
  delete process.env.USER;
  assert.equal(credentialsMatch("", "correct horse"), false);
  assert.throws(() => issueSessionToken());
});

test("a fresh token verifies, an edited one does not", () => {
  const token = issueSessionToken();
  assert.equal(verifySessionToken(token), true);
  const [payload, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ iat: 0, exp: 4102444800, jti: "x" })).toString("base64url");
  assert.equal(verifySessionToken(`${forged}.${sig}`), false);
  assert.equal(verifySessionToken(`${payload}.`), false);
  assert.equal(verifySessionToken("nonsense"), false);
  assert.equal(verifySessionToken(undefined), false);
});

test("changing the password signs every session out", () => {
  const token = issueSessionToken();
  process.env.PASSWORD = "a new password";
  assert.equal(verifySessionToken(token), false);
  delete process.env.PASSWORD;
  assert.equal(verifySessionToken(token), false);
});

test("a cookie is no offline check of the password when a server secret is set", () => {
  process.env.SECURITY_SALT = "a".repeat(40);
  const token = issueSessionToken();
  assert.equal(verifySessionToken(token), true);
  assert.notEqual(token.split(".")[1], oldSignature(token));
  // The key needs the server secret too, so USER and PASSWORD alone never verify a cookie.
  process.env.SECURITY_SALT = "b".repeat(40);
  assert.equal(verifySessionToken(token), false);
});

test("without a server secret the key is still not the plain HMAC of the pair", () => {
  const token = issueSessionToken();
  assert.equal(verifySessionToken(token), true);
  assert.notEqual(token.split(".")[1], oldSignature(token));
});

test("signing out ends every session issued before it, and only those", () => {
  const token = issueSessionToken();
  const issued = JSON.parse(Buffer.from(token.split(".")[0]!, "base64url").toString("utf8")) as { ims: number };
  assert.equal(typeof issued.ims, "number");
  assert.equal(verifySessionToken(token, issued.ims - 1), true);
  assert.equal(verifySessionToken(token, issued.ims), false);
  assert.equal(verifySessionToken(token, Date.now() + 1000), false);
});
