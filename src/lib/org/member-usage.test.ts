import assert from "node:assert/strict";
import { test } from "node:test";

import { memberTokensSaved } from "./member-usage";

test("a member who does not share usage statistics shows no tokens saved", () => {
  assert.deepEqual(memberTokensSaved(900, false), { tokensSaved: 0, shareUsage: false });
});

test("a member who shares, or whose choice predates the migration, shows their tokens saved", () => {
  assert.deepEqual(memberTokensSaved(900, true), { tokensSaved: 900, shareUsage: true });
  assert.deepEqual(memberTokensSaved(900, undefined), { tokensSaved: 900, shareUsage: true });
  assert.deepEqual(memberTokensSaved(900, null), { tokensSaved: 900, shareUsage: true });
});
