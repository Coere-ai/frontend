import assert from "node:assert/strict";
import { test } from "node:test";

import { lastMonthName, monthParts } from "./period";

test("the title month is the UTC month", () => {
  assert.deepEqual(monthParts(Date.parse("2026-12-01T09:00:00Z")), { month: "December", year: "2026" });
  // 23:30 on Nov 30 in Los Angeles is already December in UTC.
  assert.deepEqual(monthParts(Date.parse("2026-11-30T23:30:00-08:00")), { month: "December", year: "2026" });
});

test("last month wraps the year", () => {
  assert.equal(lastMonthName(Date.parse("2026-12-15T00:00:00Z")), "November");
  assert.equal(lastMonthName(Date.parse("2027-01-02T00:00:00Z")), "December");
});
