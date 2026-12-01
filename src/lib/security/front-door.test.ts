import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { frontDoor, type FrontDoorDeps, type FrontDoorRequest } from "./front-door";
import type { ProxyNote } from "./proxy-db";

afterEach(() => {
  delete process.env.SECURITY_ALLOW_IPS;
});

function deps(blocked: string[]) {
  const notes: ProxyNote[] = [];
  const d: FrontDoorDeps = {
    isBlocked: async (a) => a !== null && blocked.includes(a),
    fold: () => 1,
    note: async (n) => {
      notes.push(n);
    },
    later: () => {},
  };
  return { d, notes };
}

const req = (o: Partial<FrontDoorRequest> = {}): FrontDoorRequest => ({
  pathname: "/about", search: "", address: "203.0.113.7", userAgent: "Mozilla/5.0", country: "NZ", admin: false, ...o,
});

test("a blocked address gets a 403 on any path, noted", async () => {
  const { d, notes } = deps(["203.0.113.7"]);
  assert.deepEqual(await frontDoor(req(), d), { status: 403, body: "Forbidden" });
  assert.deepEqual(await frontDoor(req({ pathname: "/api/v1/anthropic/v1/messages" }), d), { status: 403, body: "Forbidden" });
  assert.equal(notes[0].kind, "blocked_request");
  assert.equal(notes[0].route, "/about");
  assert.equal(await frontDoor(req({ address: "203.0.113.8" }), d), null);
});

test("the admin session passes a block on the admin paths only", async () => {
  const { d } = deps(["203.0.113.7"]);
  assert.equal(await frontDoor(req({ pathname: "/admin/security", admin: true }), d), null);
  assert.equal(await frontDoor(req({ pathname: "/api/admin/security", admin: true }), d), null);
  assert.equal((await frontDoor(req({ pathname: "/dashboard", admin: true }), d))?.status, 403);
  assert.equal((await frontDoor(req({ pathname: "/admin/security", admin: false }), d))?.status, 403);
  assert.equal((await frontDoor(req({ pathname: "/administrator", admin: true }), d))?.status, 403);
});

test("an address on the owner's allow list is never blocked", async () => {
  process.env.SECURITY_ALLOW_IPS = "198.51.100.0/24, junk";
  const { d } = deps(["198.51.100.9"]);
  assert.equal(await frontDoor(req({ address: "198.51.100.9" }), d), null);
});

test("a probe gets a 404 and a note that names the rule, not the request", async () => {
  const { d, notes } = deps([]);
  assert.deepEqual(await frontDoor(req({ pathname: "/wp-login.php" }), d), { status: 404, body: "Not found" });
  assert.deepEqual(await frontDoor(req({ search: "?q=' or '1'='1" }), d), { status: 404, body: "Not found" });
  assert.deepEqual(notes.map((n) => [n.kind, n.reason]), [["scanner_probe", "WordPress path"], ["suspicious_request", "SQL injection"]]);
  assert.ok(notes.every((n) => !JSON.stringify(n).includes("'1'='1")));
});

test("a folded hit writes nothing yet", async () => {
  const { d, notes } = deps([]);
  d.fold = () => 0;
  assert.equal((await frontDoor(req({ pathname: "/.env" }), d))?.status, 404);
  assert.equal(notes.length, 0);
});
