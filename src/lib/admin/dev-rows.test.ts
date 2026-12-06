import assert from "node:assert/strict";
import { test } from "node:test";

import { devFileName, filterEvents, filterGroups, groupText, shownJson, shownText, toDevPayload, utcStamp } from "./dev-rows";

const U1 = "0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f";

const RAW = {
  today: { errors: 9, warnings: 2, signed_in: 3, anonymous: 8 },
  open_groups: 2,
  resolved_groups: 1,
  groups: [
    {
      fingerprint: "0123456789abcdef",
      kind: "error",
      message: "TypeError: Cannot read properties of undefined (reading 'name')",
      top_frame: "renderRow@<h>.js",
      status: "open",
      first_seen: "2026-12-02T09:00:00Z",
      last_seen: "2026-12-04T10:15:00Z",
      resolved_at: null,
      came_back_at: "2026-12-04T10:15:00Z",
      count: 14,
      users: 1,
      anonymous: 9,
      stack: "at renderRow (https://www.coere.ai/_next/static/chunks/a.js:1:20)",
      sources: [{ source: "site", page: "/pricing", n: 10 }, { source: "extension", page: "console", n: 4 }],
      browsers: [{ browser: "Chrome", os: "macOS", n: 14 }],
      versions: [{ version: "a1b2c3d", n: 14 }],
      accounts: [{ id: U1, username: "maya_collins", n: 5 }],
      recent: [{ at: "2026-12-04T10:15:00Z", source: "site", page: "/pricing", browser: "Chrome", os: "macOS", app_version: "a1b2c3d", user_id: U1, username: "maya_collins", repeats: 1 }],
    },
    { fingerprint: "fedcba9876543210", kind: "warning", message: "Warning: unique key", status: "open", first_seen: "2026-12-03T09:00:00Z", last_seen: "2026-12-04T08:00:00Z", count: 2, users: 0, anonymous: 2, sources: [], browsers: [], versions: [], accounts: [], recent: [] },
    { fingerprint: "aaaaaaaaaaaaaaaa", kind: "rejection", message: "Error: load failed", status: "resolved", first_seen: "2026-12-01T09:00:00Z", last_seen: "2026-12-01T10:00:00Z", resolved_at: "2026-12-02T00:00:00Z", count: 1, users: 0, anonymous: 1 },
  ],
  events: [
    { id: 3, fingerprint: "0123456789abcdef", at: "2026-12-04T10:15:00Z", kind: "error", message: "TypeError: x", stack: "at f (a.js:1:1)", source: "site", page: "/pricing", browser: "Chrome", os: "macOS", app_version: "a1b2c3d", user_id: U1, username: "maya_collins", repeats: 2, status: "open" },
    { id: 2, fingerprint: "fedcba9876543210", at: "2026-12-04T08:00:00Z", kind: "warning", message: "Warning: unique key", stack: null, source: "extension", page: "console", browser: "Chrome", os: "Windows", app_version: "4.2.0", user_id: null, username: null, repeats: 1, status: "open" },
    { id: 1, fingerprint: "aaaaaaaaaaaaaaaa", at: "2026-12-01T10:00:00Z", kind: "rejection", message: "Error: load failed", stack: null, source: "site", page: "/", browser: "Safari", os: "iOS", app_version: null, user_id: null, username: null, repeats: 1, status: "resolved" },
  ],
};

const NOW = "2026-12-04T11:00:00.000Z";

test("the reader's answer is read with every field, and junk reads as empty", () => {
  const p = toDevPayload(RAW);
  assert.deepEqual(p.today, { errors: 9, warnings: 2, signedIn: 3, anonymous: 8 });
  assert.equal(p.groups.length, 3);
  const g = p.groups[0]!;
  assert.deepEqual(g.sources, [{ label: "/pricing", n: 10 }, { label: "extension console", n: 4 }]);
  assert.deepEqual(g.browsers, [{ label: "Chrome on macOS", n: 14 }]);
  assert.equal(g.cameBackAt, "2026-12-04T10:15:00Z");
  assert.equal(g.recent[0]!.username, "maya_collins");
  assert.equal(p.events[1]!.source, "extension");
  const junk = toDevPayload("nope");
  assert.deepEqual([junk.groups, junk.events, junk.openGroups], [[], [], 0]);
});

test("the filters split errors from warnings, and open from resolved", () => {
  const p = toDevPayload(RAW);
  assert.deepEqual(filterGroups(p.groups, "all", "open").map((g) => g.kind), ["error", "warning"]);
  assert.deepEqual(filterGroups(p.groups, "errors", "open").map((g) => g.kind), ["error"]);
  assert.deepEqual(filterGroups(p.groups, "warnings", "open").map((g) => g.kind), ["warning"]);
  // A promise rejection counts as an error.
  assert.deepEqual(filterGroups(p.groups, "errors", "resolved").map((g) => g.kind), ["rejection"]);
  assert.deepEqual(filterEvents(p.events, "all", "open").map((e) => e.id), [3, 2]);
  assert.deepEqual(filterEvents(p.events, "warnings", "resolved"), []);
});

test("Server keeps what the server recorded, named by its route", () => {
  const p = toDevPayload({
    groups: [{ fingerprint: "1111111111111111", kind: "error", message: "POST /api/v1/cloud/app/call 503", status: "open", sources: [{ source: "server", page: "/api/v1/cloud/app/call", n: 3 }] }, ...RAW.groups],
    events: [{ id: 9, fingerprint: "1111111111111111", kind: "error", message: "POST /api/v1/cloud/app/call 503", source: "server", page: "/api/v1/cloud/app/call", status: "open" }, ...RAW.events],
  });
  assert.deepEqual(filterGroups(p.groups, "server", "open").map((g) => g.fingerprint), ["1111111111111111"]);
  assert.deepEqual(p.groups[0]!.sources, [{ label: "server /api/v1/cloud/app/call", n: 3 }]);
  assert.deepEqual(filterEvents(p.events, "server", "open").map((e) => e.id), [9]);
});

test("Copy all and Download .txt hand over the groups on screen as plain text", () => {
  const p = toDevPayload(RAW);
  const text = shownText({ grouped: true, groups: filterGroups(p.groups, "all", "open"), events: [], kind: "all", status: "open", now: NOW });
  assert.match(text, /^Coere browser errors and warnings, open: 2 groups\. Taken 2026-12-04 11:00 UTC\./);
  assert.match(text, /\[open, came back\] TypeError: Cannot read properties of undefined \(reading 'name'\)/);
  assert.match(text, /Seen 14 times by 1 account and 9 anonymous\./);
  assert.match(text, /Where: \/pricing \(10\), extension console \(4\)/);
  assert.match(text, / {4}at renderRow/);
  assert.match(text, /\[open\] Warning: unique key/);
  assert.ok(text.endsWith("\n"));
});

test("with grouping off, the text lists each report", () => {
  const p = toDevPayload(RAW);
  const text = shownText({ grouped: false, groups: [], events: filterEvents(p.events, "all", "open"), kind: "all", status: "open", now: NOW });
  assert.match(text, /open: 2 events\./);
  assert.match(text, /2026-12-04 10:15 UTC \[error\] TypeError: x\n {2}\/pricing, Chrome on macOS, a1b2c3d, an account, 2 times\./);
  assert.match(text, /extension console, Chrome on Windows, 4\.2\.0, anonymous\./);
});

test("no file or copy names an account", () => {
  const p = toDevPayload(RAW);
  for (const grouped of [true, false]) {
    const o = { grouped, groups: p.groups, events: p.events, kind: "all" as const, status: "open" as const, now: NOW };
    for (const out of [shownText(o), shownJson(o)]) {
      assert.doesNotMatch(out, /maya_collins/);
      assert.ok(!out.includes(U1));
    }
  }
});

test("Export .json holds the same items with the view it was taken from", () => {
  const p = toDevPayload(RAW);
  const json = JSON.parse(shownJson({ grouped: true, groups: filterGroups(p.groups, "errors", "open"), events: [], kind: "errors", status: "open", now: NOW }));
  assert.deepEqual([json.taken, json.kind, json.status, json.grouped], [NOW, "errors", "open", true]);
  assert.equal(json.items.length, 1);
  assert.deepEqual([json.items[0].count, json.items[0].accounts, json.items[0].anonymous, json.items[0].cameBack], [14, 1, 9, true]);
  const flat = JSON.parse(shownJson({ grouped: false, groups: [], events: p.events, kind: "all", status: "open", now: NOW }));
  assert.deepEqual(flat.items.map((i: { signedIn: boolean }) => i.signedIn), [true, false, false]);
});

test("a group's text says resolved, and the file is named by the day", () => {
  const p = toDevPayload(RAW);
  assert.match(groupText(p.groups[2]!), /^\[resolved\] Error: load failed/);
  assert.match(groupText(p.groups[2]!), /Promise rejection\./);
  assert.equal(devFileName(NOW, "txt"), "coere-browser-errors-2026-12-04.txt");
  assert.equal(devFileName(NOW, "json"), "coere-browser-errors-2026-12-04.json");
  assert.equal(utcStamp("bad"), "");
});
