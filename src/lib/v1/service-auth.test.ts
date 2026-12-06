import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { checkService, parseServiceSecret, serviceSecrets, SERVICE_HEADER, SERVICE_USER_HEADER, signService } from "./service-auth";

// The shared test vector, word for word as coere-v2's packages/api/src/cloud/service-auth.ts
// has it. The secret is 32 bytes counting 1 to 32, made up for tests and used nowhere else.
const V = {
  secret: "AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA",
  method: "POST",
  path: "/api/v1/anthropic/v1/messages",
  userId: "6f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b",
  body: '{"model":"test","max_tokens":1}',
  now: 1_765_000_000_000,
  header: "v1.1765000000.zy_uwqAQ1KWWdszffbtfVF5MUcmVMg6JGhXCm2Q8ypw",
};

const secret = parseServiceSecret(V.secret)!;
const body = new TextEncoder().encode(V.body);
const request = { method: V.method, path: V.path, userId: V.userId, body };

function check(headers: Record<string, string>, now: number, over: { path?: string; body?: Uint8Array; secrets?: Array<Buffer | null> } = {}) {
  return checkService(
    over.secrets ?? [secret],
    { method: V.method, path: over.path ?? V.path, body: over.body ?? body, header: headers[SERVICE_HEADER] ?? null, user: headers[SERVICE_USER_HEADER] ?? null },
    now,
  );
}

describe("the service credential", () => {
  it("matches the header coere-v2 signs for the shared vector", () => {
    assert.equal(signService(secret, request, V.now)[SERVICE_HEADER], V.header);
    assert.deepEqual(check({ [SERVICE_HEADER]: V.header, [SERVICE_USER_HEADER]: V.userId }, V.now), { ok: true, userId: V.userId });
  });

  it("holds for 60 seconds either side, and no longer", () => {
    const h = signService(secret, request, V.now);
    assert.equal(check(h, V.now + 60_000).ok, true);
    assert.equal(check(h, V.now - 60_000).ok, true);
    assert.deepEqual(check(h, V.now + 61_000), { ok: false, reason: "stale" });
    assert.deepEqual(check(h, V.now - 61_000), { ok: false, reason: "stale" });
  });

  it("refuses a forged header, another path, body or user", () => {
    const h = signService(secret, request, V.now);
    assert.deepEqual(check(signService(Buffer.alloc(32, 7), request, V.now), V.now), { ok: false, reason: "bad_mac" });
    assert.deepEqual(check(h, V.now, { path: "/api/v1/jev" }), { ok: false, reason: "bad_mac" });
    assert.deepEqual(check(h, V.now, { body: new TextEncoder().encode("{}") }), { ok: false, reason: "bad_mac" });
    assert.deepEqual(check({ ...h, [SERVICE_USER_HEADER]: "00000000-0000-4000-8000-000000000000" }, V.now), { ok: false, reason: "bad_mac" });
  });

  it("takes the next secret during a rotation", () => {
    const next = Buffer.alloc(32, 9);
    assert.deepEqual(check(signService(next, request, V.now), V.now, { secrets: [secret, next] }), { ok: true, userId: V.userId });
  });

  it("says absent with no headers, and refuses with no secret or a malformed header", () => {
    assert.deepEqual(check({}, V.now), { ok: false, reason: "absent" });
    const h = signService(secret, request, V.now);
    assert.deepEqual(check(h, V.now, { secrets: [null, null] }), { ok: false, reason: "no_secret" });
    assert.deepEqual(check({ ...h, [SERVICE_HEADER]: "v2.1.abc" }, V.now), { ok: false, reason: "malformed" });
    assert.deepEqual(check({ [SERVICE_HEADER]: V.header }, V.now), { ok: false, reason: "malformed" });
    assert.deepEqual(check({ ...h, [SERVICE_USER_HEADER]: "NOT-A-UUID" }, V.now), { ok: false, reason: "malformed" });
  });

  it("reads secrets of 32 bytes or more from the environment by name", () => {
    assert.equal(parseServiceSecret(undefined), null);
    assert.equal(parseServiceSecret("AQID"), null);
    assert.equal(parseServiceSecret("not base64url!"), null);
    const [now, next] = serviceSecrets({ COERE_SERVICE_SECRET: V.secret });
    assert.equal(now?.length, 32);
    assert.equal(next, null);
  });
});

describe("serviceSecretProblem", () => {
  it("is null for a good secret and names each refusal parseServiceSecret makes", async () => {
    const { serviceSecretProblem } = await import("./service-auth");
    assert.equal(serviceSecretProblem(V.secret), null);
    assert.ok(parseServiceSecret(V.secret));
    for (const bad of [undefined, "", "  ", `${V.secret}=`, `${V.secret.slice(0, -1)}+`, `"${V.secret}"`, "AAAA"]) {
      assert.equal(parseServiceSecret(bad), null);
      assert.ok(serviceSecretProblem(bad));
    }
  });
});
