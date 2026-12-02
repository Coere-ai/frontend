import { parseDollars } from "./money";

/**
 * What the operator types for spend limits, checked before any write: an
 * account's own four limits on /admin/users, each plan's on /admin/limits,
 * and which overrides "clear" names. Pure, so the tests pin what each form
 * may store; the server actions only call these and write the result.
 */

/** The four spend limits, in the order the forms show them. */
export const LIMIT_KINDS = ["daily", "first_build", "monthly", "lifetime"] as const;
export type LimitKind = (typeof LIMIT_KINDS)[number];

/** Each kind's column, the same name on plans and profiles. */
export const LIMIT_COLUMNS: Record<LimitKind, string> = {
  daily: "daily_limit_micros",
  first_build: "first_build_limit_micros",
  monthly: "monthly_limit_micros",
  lifetime: "lifetime_limit_micros",
};

/** Each kind's form field and the words a refusal starts with. */
const FIELDS: Record<LimitKind, { name: string; label: string }> = {
  daily: { name: "daily", label: "Daily limit" },
  first_build: { name: "firstBuild", label: "First build allowance" },
  monthly: { name: "monthly", label: "Monthly limit" },
  lifetime: { name: "lifetime", label: "Lifetime limit" },
};

export const fieldName = (kind: LimitKind): string => FIELDS[kind].name;

export type Limits = Record<LimitKind, number | null>;
export type LimitsInput = { ok: true; limits: Limits } | { ok: false; error: string };

type Get = (name: string) => unknown;

function readAll(get: Get, required: readonly LimitKind[]): LimitsInput {
  const limits = {} as Limits;
  for (const kind of LIMIT_KINDS) {
    const { name, label } = FIELDS[kind];
    const parsed = parseDollars(get(name));
    if (!parsed.ok) return { ok: false, error: `${label}: ${parsed.error}` };
    if (parsed.micros === null && required.includes(kind)) return { ok: false, error: `${label}: type an amount in dollars, like 2 or 2.50.` };
    limits[kind] = parsed.micros;
  }
  return { ok: true, limits };
}

/**
 * An account's own limits. Blank is null, which means the plan's, for every
 * one of the four. A blank lifetime limit on the plan means none at all.
 */
export function readAccountLimits(get: Get): LimitsInput {
  return readAll(get, []);
}

/**
 * A plan's limits. The first build and monthly limits must be amounts, since
 * an account with none of its own falls back to them. A blank daily limit
 * means the plan has none (off, the default), and so does a blank lifetime
 * limit.
 */
export function readPlanLimits(get: Get): LimitsInput {
  return readAll(get, ["first_build", "monthly"]);
}

/** The one amount for "set the daily limit on every plan". Blank is null, which turns it off. */
export function readDailyForAll(raw: unknown): { ok: true; micros: number | null } | { ok: false; error: string } {
  const parsed = parseDollars(raw);
  return parsed.ok ? parsed : { ok: false, error: `Daily limit: ${parsed.error}` };
}

export function isLimitKind(raw: unknown): raw is LimitKind {
  return typeof raw === "string" && (LIMIT_KINDS as readonly string[]).includes(raw);
}

/**
 * "Clear every account's own <kind> limit", which needs the operator's
 * confirm, since it changes every account that has one at once.
 */
export function checkClear(kind: unknown, confirmed: unknown): { ok: true; column: string } | { ok: false; error: string } {
  if (!isLimitKind(kind)) return { ok: false, error: "That limit does not exist. Reload the page." };
  if (confirmed !== true) return { ok: false, error: "Confirm first: this clears the limit on every account that has its own." };
  return { ok: true, column: LIMIT_COLUMNS[kind] };
}

/** A plan id as the plans table holds them. */
export function isPlanId(raw: unknown): raw is string {
  return typeof raw === "string" && /^[a-z0-9_-]{1,40}$/.test(raw);
}

/** The site_settings row of the monthly spend ceiling (migration 20261203200000_spend_cap). */
export const CEILING_KEY = "spend.monthly_ceiling";

/** The ceiling when the row is missing or broken, as spend_ceiling_micros() reads it. */
export const DEFAULT_CEILING_MICROS = 10_000_000;

/** The most the ceiling may be. The database reads anything above as this. */
export const MAX_CEILING_DOLLARS = 1_000;

/**
 * The monthly spend ceiling every account has, in dollars: an amount from
 * $0 (no AI use at all) to $1,000. Blank is refused, since the database
 * would read a missing ceiling as $10 anyway and the form should say so.
 */
export function readCeiling(raw: unknown): { ok: true; micros: number } | { ok: false; error: string } {
  const parsed = parseDollars(raw);
  if (!parsed.ok) return { ok: false, error: `Monthly ceiling: ${parsed.error}` };
  if (parsed.micros === null) return { ok: false, error: "Monthly ceiling: type an amount in dollars, like 10." };
  if (parsed.micros > MAX_CEILING_DOLLARS * 1_000_000) return { ok: false, error: `Monthly ceiling: it can be at most $${MAX_CEILING_DOLLARS.toLocaleString("en-US")}.` };
  return { ok: true, micros: parsed.micros };
}

/** A stored ceiling value as micro dollars, the way spend_ceiling_micros() reads it. */
export function ceilingOf(value: unknown): { micros: number; stored: boolean } {
  const micros = typeof value === "object" && value !== null ? (value as { micros?: unknown }).micros : undefined;
  if (typeof micros !== "number" || !Number.isFinite(micros) || micros < 0) return { micros: DEFAULT_CEILING_MICROS, stored: false };
  return { micros: Math.min(Math.trunc(micros), MAX_CEILING_DOLLARS * 1_000_000), stored: true };
}

/** PostgREST's code for a function it does not know (UNKNOWN_FUNCTION in src/lib/v1/hold-rules.ts). */
const UNKNOWN_FUNCTION = "PGRST202";

/**
 * The ceiling as it stands: the stored row (`stored`), and whether the
 * database enforces it (`enforced`), read from spend_ceiling_micros(), which
 * arrives with reserve_spend's ceiling in migration 20261203200000_spend_cap.
 * Before that migration the row can be saved, but no hold reads it, so the
 * page must not call it enforced. Once it has run, the database's own
 * reading is the figure shown. Any other error is thrown.
 */
export function ceilingInForce(
  row: unknown,
  rpc: { data: unknown; error: { code?: string } | null },
): { micros: number; stored: boolean; enforced: boolean } {
  const { micros, stored } = ceilingOf(row);
  if (rpc.error) {
    if (rpc.error.code === UNKNOWN_FUNCTION) return { micros, stored, enforced: false };
    throw new Error(`spend_ceiling_micros failed: ${rpc.error.code ?? "unknown"}`);
  }
  const read = Number(Array.isArray(rpc.data) ? rpc.data[0] : rpc.data);
  return { micros: Number.isFinite(read) && read >= 0 ? Math.trunc(read) : micros, stored, enforced: true };
}
