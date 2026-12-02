import assert from "node:assert/strict";
import { test } from "node:test";

import { ADMIN_GROUPS, ADMIN_SECTIONS, isActive, navCount, sectionFor } from "./nav-sections";

test("every section is listed once, under one group, in the owner's groups", () => {
  assert.deepEqual(
    ADMIN_GROUPS.map((g) => [g.label, g.sections.map((s) => s.label)]),
    [
      ["Overview", ["Statistics", "Analytics"]],
      ["People", ["Users", "Organizations", "Interested"]],
      ["Money", ["Spending", "Limits"]],
      ["Trust", ["Security", "Email"]],
      ["Site", ["Launch", "Database"]],
    ],
  );
  const hrefs = ADMIN_SECTIONS.map((s) => s.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  assert.equal(new Set(ADMIN_SECTIONS.map((s) => s.id)).size, ADMIN_SECTIONS.length);
});

test("the Email row points at the panel id email", () => {
  const email = ADMIN_SECTIONS.find((s) => s.label === "Email");
  assert.deepEqual([email?.id, email?.href], ["email", "/admin/email"]);
});

test("/admin lights only itself; a section lights its own pages", () => {
  assert.equal(isActive("/admin", "/admin"), true);
  assert.equal(isActive("/admin", "/admin/users"), false);
  assert.equal(isActive("/admin/users", "/admin/users/abc"), true);
  assert.equal(isActive("/admin/users", "/admin/usersx"), false);
});

test("old addresses light the section that took them over", () => {
  assert.equal(sectionFor("/admin/cost")?.label, "Spending");
  assert.equal(sectionFor("/admin/waitlist")?.label, "Interested");
  assert.equal(sectionFor("/admin/organizations/o1")?.label, "Organizations");
  assert.equal(sectionFor("/admin")?.label, "Statistics");
  assert.equal(sectionFor("/elsewhere"), null);
});

test("a sidebar count stays narrow", () => {
  assert.equal(navCount(0), "0");
  assert.equal(navCount(1284), "1,284");
  assert.equal(navCount(9999), "9,999");
  assert.equal(navCount(12_400), "12.4K");
  assert.equal(navCount(20_000), "20K");
  assert.equal(navCount(3_150_000), "3.2M");
  assert.equal(navCount(null), null);
  assert.equal(navCount(Number.NaN), null);
  assert.equal(navCount(-1), null);
});
