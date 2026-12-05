// Seeds the Security console (migration 20261203000000_security_core): a
// month of addresses on the security log, a scanner and a guesser that the
// automatic rules blocked, one block by the operator, and one lift. Every
// address is from the ranges set aside for documentation (203.0.113.0/24,
// 198.51.100.0/24, 192.0.2.0/24), so none is a real person's.

import { insertRows, momentOf } from "./insert.mjs";
import { random } from "./people.mjs";

const PATHS = [
  ["/wp-login.php", "WordPress path"],
  ["/.env", "dot file path"],
  ["/xmlrpc.php", "WordPress path"],
  ["/.git/config", "dot file path"],
  ["/phpmyadmin/index.php", "database console path"],
  ["/vendor/phpunit/phpunit/src/Util/PHP/eval-stdin.php", "server console path"],
];

export async function seedSecurity(db, people, now) {
  const r = random(0x5ec);
  const ip = (block, n) => `${block}.${n}`;
  const at = (minutesAgo) => new Date(now - minutesAgo * 60_000).toISOString();
  const events = [];

  // Ordinary sign ins from a spread of addresses over the last two weeks.
  for (let i = 0; i < 60; i++) {
    const p = people[r.int(0, people.length - 1)];
    events.push({ kind: "sign_in", user_id: p.id, ip: ip("198.51.100", r.int(2, 250)), route: "/sign-in", country: r.pick(["US", "GB", "DE", "CA"]), created_at: momentOf(now, r.int(0, 14), r) });
  }

  // A scanner, folded into a few rows, then blocked automatically.
  for (let i = 0; i < 6; i++) {
    const [route, reason] = PATHS[i];
    events.push({ kind: "scanner_probe", ip: "203.0.113.45", route, reason, hits: i === 0 ? 1 : 20, country: "NL", created_at: at(95 - i * 2) });
  }
  events.push({ kind: "ip_blocked", ip: "203.0.113.45", route: "/phpmyadmin/index.php", reason: "Blocked for an hour after too many scanner probe events", created_at: at(84) });
  events.push({ kind: "blocked_request", ip: "203.0.113.45", route: "/", reason: "Address is blocked", hits: 14, country: "NL", created_at: at(40) });

  // Someone guessing passwords for one account from one address.
  const target = people[3];
  for (let i = 0; i < 9; i++) events.push({ kind: "sign_in_failed", user_id: target.id, ip: "192.0.2.77", route: "/sign-in", reason: "Wrong password", country: "RO", created_at: at(300 - i * 4) });
  events.push({ kind: "rate_limited", ip: "192.0.2.77", route: "/sign-in", reason: "Sign in limit for one address", hits: 6, country: "RO", created_at: at(262) });

  // Odd queries and an attack tool.
  events.push({ kind: "suspicious_request", ip: "203.0.113.9", route: "/blog", reason: "SQL injection", hits: 3, country: "US", created_at: at(700) });
  events.push({ kind: "suspicious_request", ip: "198.51.100.200", route: "/about", reason: "attack tool user agent", country: "SG", created_at: at(1500) });
  events.push({ kind: "token_rejected", ip: "198.51.100.31", route: "/api/v1/account", country: "US", created_at: at(20) });
  events.push({ kind: "admin_sign_in", ip: "198.51.100.10", route: "/admin", country: "US", created_at: at(15) });

  // Every row names its hits, since a column one row sets is null in the others.
  // Thin v4's cloud events (migration 17, T13a): a busy browser over a lane, a second frame session from a new address, and a refused rules document.
  const cloud = people[5];
  events.push({ kind: "cloud_rate_limited", user_id: cloud.id, ip: ip("198.51.100", 77), route: "/api/v1/cloud/context", reason: "Cloud request limit (cloud.context)", hits: 3, country: "US", created_at: at(300) });
  events.push({ kind: "frame_session", user_id: cloud.id, ip: ip("192.0.2", 18), route: "/api/v1/cloud/app/session", reason: "Second frame session for a device from a new address", country: "GB", created_at: at(240) });
  events.push({ kind: "rules_refused", user_id: people[9].id, ip: ip("198.51.100", 31), route: "/api/dev-errors", reason: "Rules refused: rollback", created_at: at(600) });
  await insertRows(db, "public.security_events", events.map((e) => ({ hits: 1, route: null, reason: null, user_id: null, country: null, ...e })));
  await insertRows(db, "public.ip_blocks", [
    { target: "203.0.113.45/32", source: "auto", reason: "Automatic: scanner probe", created_at: at(84), expires_at: at(-36) },
    { target: "192.0.2.0/24", source: "manual", reason: "Password guessing from a hosting range", created_at: at(250), expires_at: at(-6 * 24 * 60) },
    { target: "203.0.113.120/32", source: "auto", reason: "Automatic: suspicious request", created_at: at(3 * 24 * 60), expires_at: at(3 * 24 * 60 - 60) },
  ]);
  await insertRows(db, "public.security_lifts", [
    { kind: "ip", key_hash: "5d41402abc4b2a76b9719d911017c592", label: "198.51.100.64", reason: "A school lab behind one address", created_at: at(2 * 24 * 60), expires_at: at(-5 * 24 * 60) },
  ]);
}
