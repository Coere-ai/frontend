import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { checkSignUpGate, countSignUp, SIGN_UPS_PER_ADDRESS_DAY, type GateDeps } from "./sign-up-gate";

/** A stand in for the database: devices that made an account, lifts, and the per address day counter. */
function world(o: { taken?: string[]; lifted?: string[]; dayHits?: Record<string, number> } = {}) {
  const day = new Map(Object.entries(o.dayHits ?? {}));
  const deps: GateDeps = {
    deviceTaken: async (id) => (o.taken ?? []).includes(id),
    isLifted: async (kind, subject) => (o.lifted ?? []).includes(`${kind}:${subject}`),
    peekDay: async (subject) => day.get(subject) ?? 0,
    hitDay: async (subject) => {
      day.set(subject, (day.get(subject) ?? 0) + 1);
    },
  };
  return { deps, day };
}

describe("one account per device", () => {
  it("lets a new device make an account", async () => {
    assert.deepEqual(await checkSignUpGate(world().deps, "dev1", "203.0.113.7"), { ok: true, deviceLifted: false });
  });

  it("refuses a device that already made one", async () => {
    assert.deepEqual(await checkSignUpGate(world({ taken: ["dev1"] }).deps, "dev1", "203.0.113.7"), { ok: false, reason: "device" });
  });

  it("lets a lifted device make another", async () => {
    const { deps } = world({ taken: ["dev1"], lifted: ["device:device:dev1"] });
    assert.deepEqual(await checkSignUpGate(deps, "dev1", "203.0.113.7"), { ok: true, deviceLifted: true });
  });

  it("refuses a browser with no device id, since the cookie could not be set", async () => {
    assert.deepEqual(await checkSignUpGate(world().deps, null, "203.0.113.7"), { ok: false, reason: "no_device" });
  });
});

describe("sign ups per address a day", () => {
  it(`allows ${SIGN_UPS_PER_ADDRESS_DAY} a day from one address`, async () => {
    const { deps } = world();
    for (let i = 0; i < SIGN_UPS_PER_ADDRESS_DAY; i += 1) {
      assert.equal((await checkSignUpGate(deps, `dev${i}`, "203.0.113.7")).ok, true);
      await countSignUp(deps, "203.0.113.7");
    }
    assert.deepEqual(await checkSignUpGate(deps, "dev9", "203.0.113.7"), { ok: false, reason: "address_day" });
  });

  it("counts every address in one IPv6 /64 as one", async () => {
    const { deps } = world();
    for (let i = 1; i <= SIGN_UPS_PER_ADDRESS_DAY; i += 1) await countSignUp(deps, `2001:db8:1:2::${i}`);
    assert.deepEqual(await checkSignUpGate(deps, "devx", "2001:db8:1:2::ffff"), { ok: false, reason: "address_day" });
    assert.equal((await checkSignUpGate(deps, "devx", "2001:db8:1:3::1")).ok, true);
  });

  it("lets a lifted address past the day limit", async () => {
    const { deps } = world({ dayHits: { "ip:203.0.113.7": 3 }, lifted: ["ip:ip:203.0.113.7"] });
    assert.equal((await checkSignUpGate(deps, "dev1", "203.0.113.7")).ok, true);
  });

  it("checks the device before the address", async () => {
    const { deps } = world({ taken: ["dev1"], dayHits: { "ip:203.0.113.7": 3 } });
    assert.deepEqual(await checkSignUpGate(deps, "dev1", "203.0.113.7"), { ok: false, reason: "device" });
  });
});
