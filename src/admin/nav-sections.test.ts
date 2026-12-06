import assert from "node:assert/strict";
import { test } from "node:test";

import { ADMIN_GROUPS, ADMIN_SECTIONS, isActive, sectionFor } from "./nav-sections";

test("every section is listed once, under one group, in the owner's groups", () => {
  assert.deepEqual(
    ADMIN_GROUPS.map((g) => [g.label, g.sections.map((s) => s.label)]),
    [
      ["Overview", ["Statistics", "Analytics"]],
      ["People", ["Users", "Organizations", "Interested"]],
      ["Growth", ["Growth", "Retention", "Custom"]],
      ["Requests", ["Inbox", "Access", "Hiring"]],
      ["Money", ["Subscriptions", "Spending", "Limits"]],
      ["Trust", ["Security", "Email"]],
      ["Site", ["Launch", "Database", "Dev"]],
    ],
  );
  const hrefs = ADMIN_SECTIONS.map((s) => s.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  assert.equal(new Set(ADMIN_SECTIONS.map((s) => s.id)).size, ADMIN_SECTIONS.length);
});

test("the Requests pages light their own rows", () => {
  assert.equal(sectionFor("/admin/inbox")?.label, "Inbox");
  assert.equal(sectionFor("/admin/access")?.label, "Access");
  assert.equal(sectionFor("/admin/hiring")?.label, "Hiring");
});

test("the Dev row lights the Dev page", () => {
  assert.deepEqual([sectionFor("/admin/dev")?.id, sectionFor("/admin/dev")?.href], ["dev", "/admin/dev"]);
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

test("the growth pages light their own rows", () => {
  assert.equal(sectionFor("/admin/custom")?.label, "Custom");
  assert.equal(sectionFor("/admin/growth")?.label, "Growth");
  assert.equal(sectionFor("/admin/retention")?.id, "retention");
});

test("old addresses light the section that took them over", () => {
  assert.equal(sectionFor("/admin/cost")?.label, "Spending");
  assert.equal(sectionFor("/admin/waitlist")?.label, "Interested");
  assert.equal(sectionFor("/admin/organizations/o1")?.label, "Organizations");
  assert.equal(sectionFor("/admin")?.label, "Statistics");
  assert.equal(sectionFor("/elsewhere"), null);
});
