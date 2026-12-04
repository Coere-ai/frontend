import assert from "node:assert/strict";
import { test } from "node:test";

import { groupKey, MAX_MESSAGE, MAX_STACK, normalizeMessage, scrubMessage, scrubPath, scrubStack, scrubText, topFrame } from "./scrub";

test("a URL loses its query and hash, and ids in its path", () => {
  assert.equal(scrubText("failed https://www.coere.ai/invite/abc123def456ghi?code=XYZ#top"), "failed https://www.coere.ai/invite/:id");
  assert.equal(scrubText("at https://www.coere.ai/_next/static/chunks/0f3a9c1b.js?dpl=dpl_abc:1:2345"), "at https://www.coere.ai/_next/static/chunks/0f3a9c1b.js:1:2345");
  assert.equal(scrubText("see https://www.coere.ai/admin/users/0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f"), "see https://www.coere.ai/admin/users/:id");
});

test("a frame keeps its line and column", () => {
  assert.equal(scrubText("at f (https://www.coere.ai/_next/static/chunks/main.js:1:2345)"), "at f (https://www.coere.ai/_next/static/chunks/main.js:1:2345)");
  assert.equal(scrubText("at f (https://www.coere.ai/_next/static/chunks/main.js:1:1234567)"), "at f (https://www.coere.ai/_next/static/chunks/main.js:1:1234567)");
});

test("emails, uuids, long numbers, keys and tokens go", () => {
  assert.equal(scrubText("no account for maya.collins@fernhill.example"), "no account for <email>");
  assert.equal(scrubText("row 0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f missing"), "row <id> missing");
  assert.equal(scrubText("card 4242424242424242 and phone 5551234567"), "card <n> and phone <n>");
  assert.equal(scrubText("index 12345 is fine"), "index 12345 is fine");
  assert.equal(scrubText(`token coere_dev_${"a".repeat(43)}`), "token <key>");
  assert.equal(scrubText(`key sk-ant-api03-${"Ab1".repeat(10)}`), "key <key>");
  assert.equal(scrubText("jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc"), "jwt <key>");
  assert.equal(scrubText("Authorization: Bearer abc.def-ghi_jkl"), "Authorization: <key>");
  assert.equal(scrubText("hash 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"), "hash <key>");
});

test("a long quoted string, which could be words a person typed, goes", () => {
  assert.equal(scrubText(`Unexpected token in "Dear Theo, here is my medical history from last year"`), `Unexpected token in "<text>"`);
  assert.equal(scrubText("Cannot read properties of undefined (reading 'title')"), "Cannot read properties of undefined (reading 'title')");
});

test("a message is one line, cut, never empty", () => {
  assert.equal(scrubMessage("a\n  b\tc"), "a b c");
  assert.equal(scrubMessage("x".repeat(1000)).length, MAX_MESSAGE);
  assert.equal(scrubMessage(""), "Unknown error");
  assert.equal(scrubMessage(undefined), "Unknown error");
});

test("a stack keeps eight scrubbed frames and drops the message line", () => {
  const frames = Array.from({ length: 12 }, (_, i) => `    at f${i} (https://www.coere.ai/_next/static/chunks/main.js?x=${i}:1:${i})`);
  const out = scrubStack(["TypeError: maya@fernhill.example", ...frames].join("\n"));
  assert.ok(out);
  const lines = out.split("\n");
  assert.equal(lines.length, 8);
  assert.equal(lines[0], "at f0 (https://www.coere.ai/_next/static/chunks/main.js:1:0)");
  assert.doesNotMatch(out, /fernhill|\?x=/);
  assert.ok(scrubStack(Array.from({ length: 8 }, () => `at ${"g".repeat(400)} (https://a.example/x.js:1:1)`).join("\n"))!.length <= MAX_STACK);
  assert.equal(scrubStack("no frames here"), null);
  assert.equal(scrubStack(null), null);
});

test("Firefox and Safari frames are frames too", () => {
  const out = scrubStack("render@https://www.coere.ai/_next/static/chunks/page-1a2b3c4d5e6f.js:2:30\n@https://www.coere.ai/x.js:1:1");
  assert.equal(out?.split("\n").length, 2);
  assert.equal(topFrame(out), "render@page-<h>.js");
});

test("the top frame drops line, column and build hash, so one fault groups across deploys", () => {
  const a = topFrame("at Pricing (https://www.coere.ai/_next/static/chunks/0f3a9c1b2d4e5f67.js:1:2345)");
  const b = topFrame("at Pricing (https://www.coere.ai/_next/static/chunks/9e8d7c6b5a4f3e21.js:1:999)");
  assert.equal(a, "Pricing@<h>.js");
  assert.equal(a, b);
  assert.equal(topFrame("at https://www.coere.ai/app.js:1:2"), "@app.js");
  assert.equal(topFrame(null), "");
});

test("the group key ignores numbers and quoted values, and keeps the kind", () => {
  assert.equal(normalizeMessage("Index 3 out of range for 'rows'"), normalizeMessage("Index 7 out of range for 'cols'"));
  const stack = "at f (https://www.coere.ai/a.js:1:1)";
  assert.equal(groupKey("error", "Index 3", stack), groupKey("error", "Index 9", stack));
  assert.notEqual(groupKey("error", "Index 3", stack), groupKey("warning", "Index 3", stack));
  assert.notEqual(groupKey("error", "Index 3", stack), groupKey("error", "Index 3", "at g (https://www.coere.ai/a.js:1:1)"));
});

test("a path keeps its pages and loses its codes", () => {
  assert.equal(scrubPath("/pricing"), "/pricing");
  assert.equal(scrubPath("/es/blog/portable-ai-memory"), "/es/blog/portable-ai-memory");
  assert.equal(scrubPath("/r/x7Kp2mQ9vT4wZ1"), "/r/:id");
  assert.equal(scrubPath("/admin/users/0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f"), "/admin/users/:id");
  assert.equal(scrubPath("/admin/organizations/42?tab=x#y"), "/admin/organizations/:id");
  assert.equal(scrubPath(""), "/");
});
