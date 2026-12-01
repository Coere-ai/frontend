import assert from "node:assert/strict";
import { test } from "node:test";

import { memberFacingTokens, memberTokensSaved, orgTokensSaved } from "./member-usage";

test("a member who does not share usage statistics shows no tokens saved", () => {
  assert.deepEqual(memberTokensSaved(900, false), { tokensSaved: 0, shareUsage: false });
});

test("a member who shares, or whose choice predates the migration, shows their tokens saved", () => {
  assert.deepEqual(memberTokensSaved(900, true), { tokensSaved: 900, shareUsage: true });
  assert.deepEqual(memberTokensSaved(900, undefined), { tokensSaved: 900, shareUsage: true });
  assert.deepEqual(memberTokensSaved(900, null), { tokensSaved: 900, shareUsage: true });
});

// c-W3FU-2: with one member who does not share, the organization's own total less the sharers' values gave back the hidden count.
test("an organization with a member who does not share totals only the members who share", () => {
  const counted = [
    { userId: "sam", ...memberTokensSaved(3, true) },
    { userId: "ada", ...memberTokensSaved(7, false) },
  ];
  const view = memberFacingTokens(10, counted);
  assert.equal(view.total, 3);
  assert.deepEqual(view.members.map((m) => [m.userId, m.tokensSaved]), [["sam", 3], ["ada", 0]]);
});

test("an organization where every member shares keeps its own total", () => {
  const view = memberFacingTokens(10, [{ userId: "sam", ...memberTokensSaved(3, true) }, { userId: "ada", ...memberTokensSaved(5, null) }]);
  assert.equal(view.total, 10);
});

// s-W3F-SEC-2: a member's usage statistics choice is theirs, so a colleague's answer never carries it.
test("the member facing rows carry no member's usage statistics choice", () => {
  const view = memberFacingTokens(10, [{ userId: "ada", ...memberTokensSaved(7, false) }]);
  for (const m of view.members) assert.equal("shareUsage" in m, false);
});

test("the admin organization total follows the same rule", () => {
  assert.equal(orgTokensSaved(10, [memberTokensSaved(3, true), memberTokensSaved(7, false)]), 3);
  assert.equal(orgTokensSaved(10, [memberTokensSaved(3, true), memberTokensSaved(7, true)]), 10);
  assert.equal(orgTokensSaved(10, []), 10);
});
