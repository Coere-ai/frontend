/**
 * Where a sign up came from, when the link said (docs/accounts.md 17):
 * utm_source, utm_medium and utm_campaign, lowercased, each kept only when
 * it is 1 to 40 characters of letters, digits, dots, underscores and dashes,
 * so nothing a person typed rides along.
 */

export interface Utm {
  source?: string;
  medium?: string;
  campaign?: string;
}

const SHAPE = /^[a-z0-9._-]{1,40}$/;

function clean(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const low = v.trim().toLowerCase();
  return SHAPE.test(low) ? low : undefined;
}

/** From a query or URLSearchParams. Null when it carries none. */
export function readUtm(get: (name: string) => unknown): Utm | null {
  const out: Utm = {};
  const source = clean(get("utm_source"));
  const medium = clean(get("utm_medium"));
  const campaign = clean(get("utm_campaign"));
  if (source) out.source = source;
  if (medium) out.medium = medium;
  if (campaign) out.campaign = campaign;
  return Object.keys(out).length > 0 ? out : null;
}

/** A utm object from a request body or a cookie, checked again. */
export function cleanUtm(raw: unknown): Utm | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  return readUtm((name) => r[name.replace("utm_", "")]);
}
