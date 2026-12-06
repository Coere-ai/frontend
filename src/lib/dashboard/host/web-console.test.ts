import assert from "node:assert/strict";
import { test } from "node:test";

import { hostDocument, hostPageOf, servesWebConsole, shellOf, webConsoleOn } from "./web-console";

const q = (s: string) => new URLSearchParams(s);

test("a shell's frame and the popup always get the web Console, a tab only with COERE_WEB_CONSOLE", () => {
  const off = {};
  const on = { COERE_WEB_CONSOLE: "1" };
  assert.equal(servesWebConsole("/dashboard", q("shell=ext"), off), true);
  assert.equal(servesWebConsole("/welcome", q("shell=ext"), off), true);
  assert.equal(servesWebConsole("/dashboard/popup", q(""), off), true);
  assert.equal(servesWebConsole("/dashboard", q(""), off), false);
  assert.equal(servesWebConsole("/dashboard", q("shell=ext&shell=popup"), off), false);
  assert.equal(servesWebConsole("/dashboard/memory", q(""), on), true);
  assert.equal(servesWebConsole("/account", q("shell=ext"), on), false);
  assert.equal(webConsoleOn({ COERE_WEB_CONSOLE: "true" }), false);
  assert.equal(shellOf(q("shell=popup")), "popup");
  assert.equal(shellOf(q("shell=evil")), null);
});

test("each host address is its page, and an address the dashboard lacks is none", () => {
  assert.equal(hostPageOf("/dashboard"), "dashboard");
  assert.equal(hostPageOf("/dashboard/usage"), "dashboard");
  assert.equal(hostPageOf("/dashboard/popup"), "popup");
  assert.equal(hostPageOf("/welcome"), "welcome");
  assert.equal(hostPageOf("/dashboard/nothing"), null);
  assert.equal(hostPageOf("/dashboard/memory/x"), null);
  assert.equal(hostPageOf("/dashboards"), null);
});

test("the host document names the entry with the nonce, the ids and the account, escaped, and no token", () => {
  const html = hostDocument({
    page: "dashboard",
    script: "/app-assets/0123456789abcdef/assets/dashboard-a.js",
    candidates: ["a".repeat(32), "b".repeat(32)],
    account: { userId: "u1", email: "maya@fernhill.example", username: 'maya"<x>' },
    nonce: "n0nce",
  });
  assert.match(html, /<div id="app" data-extensions="a{32},b{32}" data-account="\{&quot;userId&quot;:&quot;u1&quot;,&quot;email&quot;:&quot;maya@fernhill.example&quot;,&quot;username&quot;:&quot;maya\\&quot;&lt;x&gt;&quot;,&quot;avatarUrl&quot;:null\}"><\/div>/);
  assert.match(html, /<script type="module" nonce="n0nce" src="\/app-assets\/0123456789abcdef\/assets\/dashboard-a.js"><\/script>/);
  assert.match(html, /<title>Dashboard<\/title>/);
  assert.doesNotMatch(html, /<link|<style/);
  assert.match(hostDocument({ page: "popup", script: "/x.js", candidates: [], account: null, nonce: "n" }), /data-account="null"/);
});
