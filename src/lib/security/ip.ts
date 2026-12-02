/**
 * Addresses and ranges, parsed by hand so the proxy can match a block
 * without a database read or a dependency. IPv4 and IPv6, with an IPv4
 * address written inside IPv6 (::ffff:1.2.3.4) read as the IPv4 one, the
 * way the platform may hand it over.
 */

export interface Ip {
  family: 4 | 6;
  value: bigint;
  /** The address in one canonical spelling, for keys and display. */
  text: string;
}

export interface IpRange {
  family: 4 | 6;
  base: bigint;
  bits: number;
  /** The range as `address/bits`. */
  text: string;
}

function parseV4(s: string): bigint | null {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  let v = BigInt(0);
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n > 255 || (p.length > 1 && p.startsWith("0"))) return null;
    v = (v << BigInt(8)) | BigInt(n);
  }
  return v;
}

function parseV6(s: string): bigint | null {
  if (!/^[0-9a-fA-F:.]{2,45}$/.test(s)) return null;
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const words = (part: string): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    const pieces = part.split(":");
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (i === pieces.length - 1 && p.includes(".")) {
        const v4 = parseV4(p);
        if (v4 === null) return null;
        out.push(Number(v4 >> BigInt(16)), Number(v4 & BigInt(0xffff)));
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(p)) return null;
        out.push(parseInt(p, 16));
      }
    }
    return out;
  };
  const head = words(halves[0]);
  const tail = halves.length === 2 ? words(halves[1]) : [];
  if (!head || !tail) return null;
  let all: number[];
  if (halves.length === 2) {
    const fill = 8 - head.length - tail.length;
    if (fill < 1) return null;
    all = [...head, ...new Array<number>(fill).fill(0), ...tail];
  } else {
    all = head;
  }
  if (all.length !== 8) return null;
  return all.reduce((acc, w) => (acc << BigInt(16)) | BigInt(w), BigInt(0));
}

const V4_MASK = (BigInt(1) << BigInt(32)) - BigInt(1);

function v4Text(v: bigint): string {
  return [24, 16, 8, 0].map((s) => Number((v >> BigInt(s)) & BigInt(255))).join(".");
}

function v6Text(v: bigint): string {
  const words = Array.from({ length: 8 }, (_, i) => Number((v >> BigInt((7 - i) * 16)) & BigInt(0xffff)));
  // The longest run of zero words (two or more) becomes "::".
  let best = -1;
  let bestLen = 1;
  for (let i = 0; i < 8; ) {
    if (words[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && words[j] === 0) j++;
    if (j - i > bestLen) {
      best = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = words.map((w) => w.toString(16));
  if (best < 0) return hex.join(":");
  return `${hex.slice(0, best).join(":")}::${hex.slice(best + bestLen).join(":")}`;
}

/** One address, or null for anything else (a range, a port, a name, junk). */
export function parseIp(input: string | null | undefined): Ip | null {
  if (!input) return null;
  let s = input.trim();
  if (s.length > 45) return null;
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  if (s.includes(".") && !s.includes(":")) {
    const v = parseV4(s);
    return v === null ? null : { family: 4, value: v, text: v4Text(v) };
  }
  if (!s.includes(":")) return null;
  const v = parseV6(s);
  if (v === null) return null;
  if (v >> BigInt(32) === BigInt(0xffff)) {
    const v4 = v & V4_MASK;
    return { family: 4, value: v4, text: v4Text(v4) };
  }
  return { family: 6, value: v, text: v6Text(v) };
}

/** Narrowest range an operator may block: /8 for IPv4, /32 for IPv6, the same rule as ip_blocks_range_sane. */
export const WIDEST_BITS = { 4: 8, 6: 32 } as const;

/**
 * An address or a range in `address/bits` form. The base is masked, so
 * 10.1.2.3/8 reads as 10.0.0.0/8. Null for anything else, or a range wider
 * than WIDEST_BITS.
 */
export function parseRange(input: string | null | undefined): IpRange | null {
  if (!input) return null;
  const s = input.trim();
  const slash = s.indexOf("/");
  const ip = parseIp(slash < 0 ? s : s.slice(0, slash));
  if (!ip) return null;
  const max = ip.family === 4 ? 32 : 128;
  let bits = max;
  if (slash >= 0) {
    const b = s.slice(slash + 1);
    if (!/^\d{1,3}$/.test(b)) return null;
    bits = Number(b);
    // An IPv4 range written in IPv6 form keeps its IPv4 width.
    if (s.slice(0, slash).includes(":") && ip.family === 4) bits -= 96;
    if (bits < 0 || bits > max) return null;
  }
  if (bits < WIDEST_BITS[ip.family]) return null;
  const shift = BigInt(max - bits);
  const base = (ip.value >> shift) << shift;
  const text = `${ip.family === 4 ? v4Text(base) : v6Text(base)}/${bits}`;
  return { family: ip.family, base, bits, text };
}

/** True when the range holds the address. */
export function rangeHas(range: IpRange, ip: Ip): boolean {
  if (range.family !== ip.family) return false;
  const shift = BigInt((ip.family === 4 ? 32 : 128) - range.bits);
  return ip.value >> shift === range.base >> shift;
}

/** True when the range is one address. */
export function isSingle(range: IpRange): boolean {
  return range.bits === (range.family === 4 ? 32 : 128);
}

/**
 * The unit every per address limit, fold and automatic block counts: the
 * IPv4 address itself, or the IPv6 /64 it sits in, written `net::/64`. One
 * IPv6 home or server is handed a whole /64, so counting each of its 2^64
 * addresses apart would give one machine endless fresh budgets. Null for
 * anything that is not one address.
 */
export function limitUnit(input: string | null | undefined): string | null {
  const ip = parseIp(input);
  if (!ip) return null;
  if (ip.family === 4) return ip.text;
  const shift = BigInt(64);
  return `${v6Text((ip.value >> shift) << shift)}/64`;
}
