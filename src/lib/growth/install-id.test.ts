import assert from "node:assert/strict";
import { test } from "node:test";

import { installIdAt, isFresh, parseInstallId } from "./install-id";

const AT = Date.UTC(2026, 11, 3, 12, 0, 0);
const idAt = (ms: number) => {
  const hex = ms.toString(16).padStart(12, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7d3e-9b1a-4f0c2d8e6a15`;
};

test("a UUIDv7 install id parses with its time", () => {
  assert.deepEqual(parseInstallId(idAt(AT)), { id: idAt(AT), at: AT });
  assert.equal(installIdAt(idAt(AT)), AT);
});

test("anything else is refused", () => {
  for (const bad of [
    "",
    "not an id",
    idAt(AT).toUpperCase(),
    idAt(AT).replace("-7d3e-", "-4d3e-"),
    idAt(AT).replace("-9b1a-", "-cb1a-"),
    `${idAt(AT)}0`,
    null,
    undefined,
    42,
  ]) {
    assert.equal(parseInstallId(bad), null, String(bad));
  }
});

test("fresh means made in the last day, or up to a day ahead for a fast clock", () => {
  assert.equal(isFresh(AT, AT), true);
  assert.equal(isFresh(AT - 24 * 3_600_000, AT), true);
  assert.equal(isFresh(AT - 24 * 3_600_000 - 1, AT), false);
  assert.equal(isFresh(AT + 15 * 60_000, AT), true, "a computer clock 15 minutes fast");
  assert.equal(isFresh(AT + 24 * 3_600_000, AT), true);
  assert.equal(isFresh(AT + 24 * 3_600_000 + 1, AT), false);
});
