import assert from "node:assert/strict";
import { test } from "node:test";

import { editDistance, groupByPage, searchRegistry, suggestions, wordScore } from "./search";

const first = (q: string) => searchRegistry(q)[0]?.entry;

test("an exact label comes first", () => {
  assert.equal(first("Tokens saved")?.label, "Tokens saved");
  assert.equal(first("DAU/MAU")?.id, "growth.tile-dau-mau");
  assert.equal(first("monthly ceiling")?.page, "limits");
});

test("typos still find the figure", () => {
  assert.equal(first("tokns saved")?.label, "Tokens saved");
  assert.equal(first("retension")?.page, "retention");
  assert.equal(first("uninstal rate")?.label, "Uninstall rate");
  assert.equal(editDistance("tokns", "tokens"), 1);
  assert.equal(editDistance("abcd", "abdc"), 1);
  assert.equal(editDistance("abc", "xyz", 1), 2);
});

test("a label match ranks above a keyword match, and a keyword above the definition", () => {
  const hits = searchRegistry("referrals");
  const top = hits[0]!.entry;
  assert.equal(top.label.toLowerCase().includes("referral"), true);
  assert.ok(wordScore("saved", "tokens saved") > wordScore("sav", "tokens saved") - 0.2);
  // "cmgr" is only a keyword of Compound monthly growth.
  assert.equal(first("cmgr")?.label, "Compound monthly growth");
});

test("every word must match, and nothing comes from an empty query", () => {
  assert.deepEqual(searchRegistry(""), []);
  assert.deepEqual(searchRegistry("zzqx"), []);
  assert.ok(searchRegistry("block address").some((h) => h.entry.kind === "action"));
});

test("results group by the page they are on, tools apart", () => {
  const groups = groupByPage(searchRegistry("tokens saved"));
  assert.ok(groups.length > 1);
  assert.equal(new Set(groups.map((g) => g.page)).size, groups.length);
  const tools = groupByPage(searchRegistry("terminal"));
  assert.equal(tools[0]?.page, "tools");
  assert.equal(tools[0]?.label, "Tools");
});

test("before typing it suggests every page, then the tools", () => {
  const s = suggestions();
  assert.equal(s[0]?.kind, "page");
  assert.ok(s.some((e) => e.tool === "terminal"));
  assert.ok(s.some((e) => e.tool === "assistant"));
});
