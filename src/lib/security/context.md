# src/lib/security

The site's defences: the front door in the proxy, blocked addresses, suspicious requests, rate limits and the security log.

| Name | What it does |
|---|---|
| `address.ts` | The caller's address as the platform reports it. |
| `allow.ts` | Addresses that are never blocked. |
| `blocklist.ts` | The blocked addresses one server sees. |
| `events.ts` | Writes security events. |
| `front-door.ts` | Refuses blocked and suspicious requests first. |
| `ip.ts` | Parses addresses and ranges. |
| `limit-core.ts` | The shared rate limiter's rules. |
| `limit.ts` | The live shared rate limiter. |
| `once.ts` | Logs a repeated event only once in a while. |
| `proxy-db.ts` | The proxy's two database calls. |
| `suspicious.ts` | Rules for suspicious requests. |
| `*.test.ts` | Tests for the files beside them. |
