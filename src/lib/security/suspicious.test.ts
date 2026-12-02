import assert from "node:assert/strict";
import { test } from "node:test";

import { inspectRequest } from "./suspicious";

const at = (pathname: string, search = "", userAgent: string | null = "Mozilla/5.0") => inspectRequest({ pathname, search, userAgent });

test("scanner paths are refused as probes", () => {
  for (const p of ["/wp-login.php", "/wp-admin/", "/xmlrpc.php", "/.env", "/.git/config", "/app/.env.local", "/phpmyadmin/index.php", "/cgi-bin/luci", "/vendor/phpunit/phpunit/src/Util/PHP/eval-stdin.php", "/actuator/health", "/server-status", "/backup.sql", "/index.php", "/admin.asp", "/config.yml.bak", "/%2e%2e/%2e%2e/etc/passwd"]) {
    assert.ok(at(p), p);
  }
  assert.equal(at("/wp-login.php")?.kind, "scanner_probe");
  assert.equal(at("/.env")?.reason, "dot file path");
});

test("attack patterns in a query or user agent are refused", () => {
  assert.equal(at("/blog", "?id=1 UNION SELECT password FROM users")?.reason, "SQL injection");
  assert.equal(at("/blog", "?id=1%27%20OR%20%271%27%3D%271")?.reason, "SQL injection");
  assert.equal(at("/", "?q=<script>alert(1)</script>")?.reason, "script injection");
  assert.equal(at("/", "?x=${jndi:ldap://x/a}")?.reason, "JNDI probe");
  assert.equal(at("/", "?file=../../etc/passwd")?.reason, "path traversal");
  assert.equal(at("/", "?n={{7*7}}")?.reason, "template probe");
  assert.equal(at("/", "?id=1;sleep(5)")?.reason, "SQL timing probe");
  assert.equal(at("/about", "", "sqlmap/1.7.2#stable")?.reason, "attack tool user agent");
  assert.equal(at("/about", "", "Mozilla/5.0 (compatible; Nuclei)")?.kind, "suspicious_request");
});

test("the site's own pages and their usual queries pass", () => {
  for (const [p, q] of [
    ["/", ""], ["/about", ""], ["/blog/what-is-memory", "?utm_source=x&utm_medium=email"], ["/install", ""],
    ["/dashboard/memory", ""], ["/sign-in", "?next=%2Fdashboard"], ["/api/v1/account", ""], ["/api/site/track", ""],
    ["/.well-known/security.txt", ""], ["/de/about", ""], ["/preview/resources/getting-started", ""],
    ["/admin/users", "?q=nadia&sort=spend"], ["/connect", "?ext=abcdefghijklmnopabcdefghijklmnop&challenge=Zm9vYmFyLWJhel8tLQ"],
    ["/blog", "?select=from-the-start"], ["/careers/backend-engineer", ""],
  ]) {
    assert.equal(at(p, q), null, `${p}${q}`);
  }
  assert.equal(at("/", "", null), null);
});
