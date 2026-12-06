import type { MemoryView } from "@/lib/memory/view";
import type { OrgAccess } from "@/lib/org/access";
import type { Spend } from "@/lib/v1/spend";

import type { SecurityBlockView, SecurityEventView, SecurityIpView, SecurityLiftView } from "./security-view";
import type { ActivityDay, ActivityTotals, BreakdownRow, PeakCell, PeopleSort, PeopleWindow, RangeDates } from "./activity";
import type { DayPoint } from "./by-day";
import type { AccountUsage, CostRange, KindState, KindUsage, ModelDayLine, ModelUsage, TokenCounts } from "./cost";
import type { SpentFigures } from "./cost-range";
import type { LimitKind } from "./limit-input";
import type { DayTotals } from "./totals";
import type { FullResetState } from "./full-reset";
import type { MemoryResetState } from "./memory-reset";

/**
 * What each admin data route answers. The panels are client components and
 * the loaders hold the secret key, so the shapes live here, apart from both.
 * Every figure is a number; money is integer micro dollars.
 */

/**
 * /api/admin/statistics: what the product holds as it stands, its lifetime
 * flows, and the top lists. The range and time zone parts are in
 * ActivityPayload.
 */
export interface StatisticsPayload {
  totals: {
    accounts: number;
    organizations: number;
    costMicros: number;
    tokensUsed: number;
    tokensSaved: number;
    /** Null until migration 20261126300000_admin_people adds them up in the database. */
    memories: number | null;
    chats: number | null;
    contextImports: number;
    transfers: number;
    extractions: number;
    coriChats: number;
    actionRuns: number;
    storageBytes: number;
    requests: number;
  };
  /** daily_totals by day, for the page before the activity migration has run. */
  daily: DayTotals[];
  topAccounts: { id: string; name: string; tokensSaved: number }[];
  topOrgs: { id: string; name: string; tokensSaved: number }[];
}

/**
 * /api/admin/activity?range&tz: the range's tiles with the range before, a
 * year of days for the year graph and the trends, the peak times grid in
 * the chosen zone, and what moved where. `ready` is false until migration
 * 20261126100000_activity has run, and every list is then empty.
 */
export interface ActivityPayload {
  ready: boolean;
  range: RangeDates;
  /** The zone the peak grid is grouped in: UTC, or the viewer's own by name. */
  tz: string;
  totals: ActivityTotals;
  before: ActivityTotals;
  /** The last 371 UTC days, oldest first. */
  year: ActivityDay[];
  peak: PeakCell[];
  breakdown: BreakdownRow[];
}

export interface UserRow {
  id: string;
  username: string | null;
  /** The profile picture Google gave (profiles.avatar_url); missing or null shows the initials. */
  avatarUrl?: string | null;
  plan: string;
  status: string;
  org: { id: string; name: string; role: string } | null;
  createdAt: string;
  lastSeenAt: string | null;
  devices: number;
  monthCostMicros: number;
  monthRequests: number;
  /** user_totals.cost_micros, what the lifetime limit is checked against. */
  lifetimeCostMicros: number;
  /** The account's own limits; null means the plan's. */
  monthlyLimitMicros: number | null;
  lifetimeLimitMicros: number | null;
  dailyLimitMicros: number | null;
  firstBuildLimitMicros: number | null;
  /** When the free first memory build finished; null while it is still to come. */
  firstBuildAt: string | null;
  tokensSaved: number;
  memoryBytes: number;
}

export interface PlanRow {
  id: string;
  name: string;
  monthlyLimitMicros: number;
  /** Null means no lifetime limit. */
  lifetimeLimitMicros: number | null;
  /** The daily limit, once an account's first build is done. Null means none, the default. */
  dailyLimitMicros: number | null;
  /** What the free first build may spend, in place of the monthly and daily limits until it finishes. */
  firstBuildLimitMicros: number;
}

/** A Users table row: the account as before, with its activity over the window asked for. */
export interface PersonRow extends UserRow {
  displayName: string | null;
  /** Whether the person shares usage statistics; while off, their feature counts stop. */
  shareUsage: boolean;
  chatsSaved: number;
  memorySent: number;
  /** Tokens sent into chats: the tokens moved. */
  tokensSent: number;
  aiTokens: number;
  /** AI spend over the window: all time, or the last 30 days. */
  periodCostMicros: number;
  /** True for a developer account (profiles.developer); missing for every other. */
  developer?: boolean;
  /** What the account paid all time, refunds taken off (payments); 0 before billing. */
  paidMicros: number;
}

/**
 * /api/admin/users?sort&window&q&after: one page of 50, and the counts
 * above the table. `ready` is false until migration
 * 20261126300000_admin_people has run; the page is then the newest
 * accounts, with no activity columns.
 */
export interface UsersPayload {
  ready: boolean;
  rows: PersonRow[];
  /** Where the next page starts, or null on the last page. */
  next: string | null;
  sort: PeopleSort;
  window: PeopleWindow;
  query: string;
  counts: { accounts: number; suspended: number; liveDevices: number; monthCostMicros: number; paidMonthMicros: number; paidMicros: number };
  /** False until migration 20261217000000_billing has run; what was paid then reads $0. */
  billingReady: boolean;
  signups: DayPoint[];
  plans: PlanRow[];
}

export interface Totals {
  requests: number;
  tokensUsed: number;
  costMicros: number;
  tokensSaved: number;
  contextImports: number;
  transfers: number;
  extractions: number;
  coriChats: number;
  actionRuns: number;
  memories: number;
  entities: number;
  links: number;
  chats: number;
  storageBytes: number;
}

export interface DeviceRow {
  id: string;
  name: string;
  hint: string;
  version: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  revokedReason: string | null;
}

export interface UserDetailPayload {
  /** `developer` is null until migration 20261212000000_dev_round has run. */
  user: UserRow & { displayName: string | null; memorySync: boolean; includeSensitive: boolean; developer: boolean | null };
  totals: Totals;
  month: { costMicros: number; requests: number; inputTokens: number; outputTokens: number };
  memory: { bytes: number; memories: number; chats: number; uploadedAt: string | null } | null;
  devices: DeviceRow[];
  plans: PlanRow[];
  /** spend_state(): every limit resolved, with the spend the gate checks it against. */
  spend: Spend;
  /** The last Reset memory and whether the extension applied it (migration 16 section M); no reset before it runs. */
  memoryReset: MemoryResetState;
  /** The last Reset everything and whether the extension applied it (migration 20261214000000_full_reset); no reset before it runs. */
  fullReset: FullResetState;
  /** The live free plan, the credit balance and the referrals made (migration 14). Null before it runs. */
  growth: { grant: { planId: string; endsAt: string | null; forever: boolean; source: string } | null; creditMicros: number; joined: number; qualified: number } | null;
  /** What they paid and their subscription (migration 20261217000000_billing); ready false before it runs. */
  billing: {
    ready: boolean;
    paidMicros: number;
    charges: number;
    lastPaidAt: string | null;
    subscription: { planId: string; status: string; priceMicros: number; interval: "month" | "year"; startedAt: string; renewsAt: string | null } | null;
    payments: { id: string; amountMicros: number; kind: "charge" | "refund"; source: string; createdAt: string }[];
  };
  /** Their own activity: a year by day, the peak grid and the AI breakdown over the range. */
  activity: {
    ready: boolean;
    shareUsage: boolean;
    range: RangeDates;
    tz: string;
    year: ActivityDay[];
    peak: PeakCell[];
    breakdown: BreakdownRow[];
  };
}

export interface OrgRow {
  id: string;
  name: string;
  slug: string;
  plan: string;
  members: number;
  tokensSaved: number;
  memories: number;
  chats: number;
  costMicros: number;
  createdAt: string;
}

export interface OrgsPayload {
  rows: OrgRow[];
  plans: PlanRow[];
}

export interface OrgMemberRow {
  userId: string;
  name: string;
  username: string | null;
  role: "admin" | "member";
  /** Their own access, or null when the organization's default applies. */
  access: OrgAccess | null;
  effective: OrgAccess;
  shareMemory: boolean;
  addedBy: string;
  joinedAt: string;
  /** 0 while the member has usage statistics off. */
  tokensSaved: number;
  shareUsage: boolean;
  memories: number;
  costMicros: number;
}

export interface OrgDetailPayload {
  org: OrgRow & { sharedSections: string[]; defaultAccess: OrgAccess };
  totals: Totals & { members: number };
  members: OrgMemberRow[];
  invites: { id: string; name: string; role: string; createdAt: string; expiresAt: string }[];
  sections: { key: string; name: string }[];
  plans: PlanRow[];
}

export interface WaitlistPayload {
  rows: { email: string; source: string | null; createdAt: string }[];
  total: number;
  byDay: DayPoint[];
}

/** One of the Interested page's lists, and how many each list holds. */
export interface InterestedPayload {
  list: "developers" | "connect" | "teams";
  rows: { email: string; source: string | null; createdAt: string }[];
  total: number;
  byDay: DayPoint[];
  counts: Record<"developers" | "connect" | "teams", number>;
}

export interface TableStat {
  schema: string;
  name: string;
  rows: number;
  bytes: number;
  rls: boolean;
  policies: number;
}

export interface BucketStat {
  bucket: string;
  objects: number;
  bytes: number;
}

export interface DatabasePayload {
  tables: TableStat[];
  buckets: BucketStat[];
}

/** /api/admin/database/folders, read on open and on refresh, never on the minute poll. */
export interface FoldersPayload {
  /** The largest folders in the memory bucket, named by account username where there is one. */
  folders: { folder: string; label: string; objects: number; bytes: number }[];
}

export interface SecurityPayload {
  days: number;
  daily: { date: string; signIns: number; failures: number; adminFailures: number }[];
  counts: Record<string, number>;
  rlsOff: TableStat[];
  memoryViews: { at: string; label: string }[];
  /** False before migration 20261203000000_security_core: the lists below are empty. */
  migrated: boolean;
  /** The newest security events, with the address while it is kept (30 days). */
  recent: SecurityEventView[];
  /** The addresses of the last 30 days, most suspicious first. */
  ips: SecurityIpView[];
  /** Live blocks and the ones that ended in the last 30 days, newest first. */
  blocks: SecurityBlockView[];
  /** Live lifts of a device or address. */
  lifts: SecurityLiftView[];
  /** The operator's own address, so the page can say which row is them. */
  you: string | null;
}

export interface CostPayload {
  range: CostRange;
  /** The range's first UTC day, or null for all time. */
  from: string | null;
  daily: DayPoint[];
  monthMicros: number;
  /** Today's spend (UTC), from daily_totals. */
  todayMicros: number;
  /** The range split by model, largest cost first, with the total of every model. */
  byModel: ModelUsage[];
  total: TokenCounts;
  /** The range's top accounts by cost, by tokens and by requests together; the page sorts them. */
  accounts: AccountUsage[];
  storageBytes: number;
  storageMonthMicros: number;
  /** Today, yesterday, the whole of last month and its same days as this month so far (the 1st to today's date). UTC days. */
  yesterdayMicros: number;
  lastMonthMicros: number;
  lastSameDaysMicros: number;
  /** The split by kind of call, largest cost first; null until migration 20261203300000_admin_readers runs, or when its read fails. */
  byKind: KindUsage[] | null;
  /** Why byKind is null, or "ok". */
  kindState: KindState;
  /** The first UTC day the split by kind covers: the range's own, or the last 90 days for all time. */
  kindFrom: string;
  /** Spend over the range, what it is compared with, and all time's first day of spend (cost-range.ts). */
  spent: SpentFigures;
  /** The main chart, over the range's own days. */
  chart: CostChart;
}

/** The Spending chart's data: the range's days, from its first (all time: the first day with spend) to today. */
export interface CostChart {
  from: string;
  to: string;
  /** The whole spend of each day, every day present. */
  days: DayPoint[];
  /** Each model's spend by day, the largest first, the rest folded into Other. */
  models: ModelDayLine[];
  /** Today by UTC hour, keyed "2026-12-04T13", for the today range when the day's calls were read; else null. */
  hours: { total: DayPoint[]; models: ModelDayLine[] } | null;
}

/** /admin/limits: each plan's limits, and how many accounts override each with their own. */
export interface LimitsPayload {
  plans: PlanRow[];
  accounts: number;
  /** Accounts whose free first build has finished, so the daily limit applies to them. */
  firstBuildsUsed: number;
  overrides: Record<LimitKind, number>;
  /** The monthly spend ceiling every account has (docs/accounts.md 8.10). */
  ceiling: CeilingState;
}

export interface CeilingState {
  micros: number;
  /** False when the row is not there yet or broken, so the database reads $10. */
  stored: boolean;
  /** False until migration 20261203200000_spend_cap has run: until then no hold reads the ceiling at all. */
  enforced: boolean;
  /** Accounts whose spend this UTC month has reached the ceiling, and those past 80% of it. */
  reached: number;
  near: number;
}

export interface MemoryPayload {
  center: string;
  names: Record<string, string>;
  view: MemoryView | null;
}
