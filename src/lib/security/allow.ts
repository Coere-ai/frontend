import { parseIp, parseRange, rangeHas, type IpRange } from "./ip";

/**
 * SECURITY_ALLOW_IPS: addresses or ranges, comma separated, that are never
 * blocked, by hand or automatically. For the owner's own network, so a
 * mistyped password cannot lock the operator out of the panel that lifts
 * blocks. Entries that do not parse are ignored.
 */
let cached: { raw: string; ranges: IpRange[] } | null = null;

export function allowRanges(raw: string | undefined = process.env.SECURITY_ALLOW_IPS): IpRange[] {
  const value = raw ?? "";
  if (cached && cached.raw === value) return cached.ranges;
  const ranges = value
    .split(",")
    .map((s) => parseRange(s))
    .filter((r): r is IpRange => r !== null);
  cached = { raw: value, ranges };
  return ranges;
}

/** True when the address is on the owner's allow list. */
export function isAllowedIp(address: string | null, raw?: string): boolean {
  const ip = parseIp(address);
  if (!ip) return false;
  return allowRanges(raw).some((r) => rangeHas(r, ip));
}
