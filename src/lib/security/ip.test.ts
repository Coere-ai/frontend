import assert from "node:assert/strict";
import { test } from "node:test";

import { isSingle, limitUnit, parseIp, parseRange, rangeHas } from "./ip";

test("addresses parse to one spelling", () => {
  assert.equal(parseIp("203.0.113.7")?.text, "203.0.113.7");
  assert.equal(parseIp(" 2001:DB8:0:0:0:0:0:1 ")?.text, "2001:db8::1");
  assert.equal(parseIp("[2001:db8::1]")?.text, "2001:db8::1");
  assert.equal(parseIp("::1")?.text, "::1");
  assert.equal(parseIp("::ffff:203.0.113.7")?.text, "203.0.113.7", "an IPv4 address inside IPv6 reads as IPv4");
  assert.equal(parseIp("::ffff:cb00:7107")?.text, "203.0.113.7");
});

test("anything else is not an address", () => {
  for (const s of ["", "junk", "1.2.3", "1.2.3.4.5", "256.1.1.1", "01.2.3.4", "1.2.3.4:80", "1.2.3.0/24", "2001:db8::1::2", "g::1", "1.2.3.4; drop table x", null, undefined]) {
    assert.equal(parseIp(s), null, String(s));
  }
});

test("ranges are masked and checked", () => {
  const r = parseRange("10.1.2.3/8");
  assert.equal(r?.text, "10.0.0.0/8");
  assert.ok(r && rangeHas(r, parseIp("10.200.0.1")!));
  assert.ok(r && !rangeHas(r, parseIp("11.0.0.1")!));
  assert.ok(r && !rangeHas(r, parseIp("::1")!), "families never mix");
  const one = parseRange("203.0.113.7");
  assert.ok(one && isSingle(one) && one.text === "203.0.113.7/32");
  const v6 = parseRange("2001:db8::/32");
  assert.ok(v6 && rangeHas(v6, parseIp("2001:db8:ffff::9")!));
});

test("a range wider than the database allows is refused", () => {
  assert.equal(parseRange("0.0.0.0/0"), null);
  assert.equal(parseRange("10.0.0.0/7"), null);
  assert.equal(parseRange("2001::/16"), null);
  assert.equal(parseRange("1.2.3.4/33"), null);
  assert.equal(parseRange("1.2.3.4/x"), null);
});

test("an address's limit unit: the IPv4 address, or the IPv6 /64 it sits in", () => {
  assert.equal(limitUnit("203.0.113.7"), "203.0.113.7");
  assert.equal(limitUnit("::ffff:203.0.113.7"), "203.0.113.7", "the same IPv4 address in IPv6 spelling is one unit");
  assert.equal(limitUnit("2001:DB8:1:2:aaaa:bbbb:cccc:dddd"), "2001:db8:1:2::/64");
  assert.equal(limitUnit("2001:db8:1:2::1"), limitUnit("2001:db8:1:2:ffff:ffff:ffff:ffff"), "one /64 is one unit");
  assert.notEqual(limitUnit("2001:db8:1:2::1"), limitUnit("2001:db8:1:3::1"));
  assert.equal(limitUnit("junk"), null);
  assert.equal(limitUnit(null), null);
});
