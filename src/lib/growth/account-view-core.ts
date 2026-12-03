/**
 * growth_account_view's answer, checked and typed, and the lines /account
 * draws from it. Pure, so the tests pin them.
 */

export interface AccountGrowth {
  code: string | null;
  invited: number;
  joined: number;
  qualified: number;
  /** What referrals earned: rewards credited, less those voided, restores added back. */
  earnedMicros: number;
  /** The balance: the whole ledger, admin adjustments included. */
  creditMicros: number;
  rewardsThisMonth: number;
  planId: string;
  planName: string;
  grant: { planId: string; endsAt: string | null; forever: boolean } | null;
}

const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function readAccountView(raw: unknown): AccountGrowth | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const g = r.grant && typeof r.grant === "object" ? (r.grant as Record<string, unknown>) : null;
  return {
    code: typeof r.code === "string" ? r.code : null,
    invited: n(r.invited),
    joined: n(r.joined),
    qualified: n(r.qualified),
    earnedMicros: n(r.earnedMicros),
    creditMicros: n(r.creditMicros),
    rewardsThisMonth: n(r.rewardsThisMonth),
    planId: typeof r.planId === "string" ? r.planId : "free",
    planName: typeof r.planName === "string" ? r.planName : "Free",
    grant: g ? { planId: String(g.planId ?? ""), endsAt: typeof g.endsAt === "string" ? g.endsAt : null, forever: g.forever === true } : null,
  };
}

const longDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

/** The free plan's last day: the grant ends at the start of the UTC day after it. */
export function lastFreeDay(endsAt: string): string {
  return longDay(new Date(Date.parse(endsAt) - 1).toISOString());
}

/** "Coere Premium, free for good.", "Coere Premium, free until March 31, 2027.", "Free", or the plan's name. */
export function planLine(v: Pick<AccountGrowth, "planId" | "planName" | "grant">): string {
  if (v.grant && v.grant.planId === "premium") return v.grant.forever || !v.grant.endsAt ? "Coere Premium, free for good." : `Coere Premium, free until ${lastFreeDay(v.grant.endsAt)}.`;
  if (v.grant) return v.grant.forever || !v.grant.endsAt ? `${v.planName}, free for good.` : `${v.planName}, free until ${lastFreeDay(v.grant.endsAt)}.`;
  if (v.planId === "premium") return "Coere Premium";
  return v.planName || "Free";
}

/** Dollars from micro dollars: "$5", "$12.50". */
export function creditDollars(micros: number): string {
  const d = micros / 1_000_000;
  return `$${Number.isInteger(d) ? d.toString() : d.toFixed(2)}`;
}

export const referralLink = (code: string, site = "https://www.coere.ai") => `${site}/r/${code}`;
