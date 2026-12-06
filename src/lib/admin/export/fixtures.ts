/**
 * Fixed reader output for the export's tests: what each admin reader
 * answers, already parsed, for a made up world. Not a test itself.
 */

import type { GrowthPayload } from "@/lib/admin/growth";
import { toGrowthSummary, toTimings } from "@/lib/admin/growth-rows";
import type { InvitesPayload } from "@/lib/admin/invites";
import type { RetentionPayload } from "@/lib/admin/retention";
import { toRetentionSummary } from "@/lib/admin/retention-rows";
import type { ActivityPayload, CostPayload, LimitsPayload, OrgsPayload, SecurityPayload, StatisticsPayload, UsersPayload } from "@/lib/admin/types";
import type { EmailPayload } from "@/lib/admin/email";
import type { SiteAnalytics } from "@/lib/analytics/types";

// Fixed reader output: what the readers answer, already parsed. --------------------------------

export const GROWTH: GrowthPayload = {
  range: "30d",
  grain: "day",
  needsMigration: false,
  summary: toGrowthSummary({
    from: "2026-11-05",
    to: "2026-12-04",
    usersTotal: 312,
    usersAtStart: 280,
    newUsers: 35,
    week: { newUsers: 9, previous: 6, growth: 0.5, usersTotal: 312, usersWeekAgo: 303, baseGrowth: 0.0297 },
    lastMonth: { month: "2026-11-01", newUsers: 40, previous: 32, growth: 0.25 },
    thisMonth: { month: "2026-12-01", days: 4, newUsers: 5, sameDaysLastMonth: 4, growth: 0.25 },
    compound: { firstMonth: null, lastMonth: null, months: 1, start: null, end: null, rate: null },
    activation: { eligible: 30, activated: 18, rate: 0.6 },
    invites: { created: 4, opened: 3, redeemed: 2, openRate: 0.75, redeemRate: 0.6667 },
    referrals: { linksShared: 12, linkOpens: 20, signups: 6, blocked: 1, qualified: 4, rewards: 4, creditPaidMicros: 20_000_000, viral: 0.0214 },
    active: { day: "2026-12-04", dau: 40, wau: 120, mau: 210, dauMau: 0.1905 },
    seen: { day: 55, week: 150, month: 240 },
    usage: { chatsSaved: 900, memoriesBuilt: 60, contextImports: 140, transfers: 22 },
    tokens: { ai: 4_200_000, aiCostMicros: 61_250_000, saved: 1_800_000, original: 2_400_000, timeSavedSeconds: 340_000 },
    costPerSeen: { month: "2026-11-01", costMicros: 55_000_000, seen: 230, perSeenMicros: 239_130 },
    firstBuildCost: { accounts: 20, avgMicros: 410_000 },
  }),
  series: [
    { bucket: "2026-12-03", newUsers: 2, deleted: 1, usersTotal: 311, signupsInvite: 1, signupsReferral: 0, signupsOrganic: 1, installs: 3, uninstalls: 0, dau: 38, wau: 118, mau: 209, seen: 50, chatsSaved: 30, memoriesBuilt: 2, contextImports: 5, transfers: 1, aiTokens: 120_000, aiCostMicros: 2_500_000, tokensSaved: 60_000, originalTokens: 80_000, timeSavedSeconds: 7200, creditMicros: 0 },
    { bucket: "2026-12-04", newUsers: 1, deleted: 0, usersTotal: 312, signupsInvite: 0, signupsReferral: 1, signupsOrganic: 0, installs: 1, uninstalls: 1, dau: 40, wau: 120, mau: 210, seen: 55, chatsSaved: 25, memoriesBuilt: 1, contextImports: 4, transfers: 0, aiTokens: 90_000, aiCostMicros: 1_750_000, tokensSaved: 40_000, originalTokens: 52_000, timeSavedSeconds: 5400, creditMicros: 5_000_000 },
  ],
  sources: [
    { source: "organic", utmSource: null, signups: 20 },
    { source: "organic", utmSource: "newsletter", signups: 7 },
    { source: "referral", utmSource: null, signups: 6 },
  ],
  funnel: [
    { step: 1, name: "site_visitors", label: "Site visitors", value: 1200, ownCount: true, shareOfPrevious: null },
    { step: 4, name: "accounts_made", label: "Accounts made", value: 35, ownCount: false, shareOfPrevious: null },
    { step: 5, name: "extension_connected", label: "Extension connected", value: 28, ownCount: false, shareOfPrevious: 0.8 },
  ],
  timings: toTimings([{ kind: "chat_save", ai: "all", runs: 100, units: 100, ms: 120_000, hist: [0, 10, 40, 50, 0, 0, 0, 0, 0, 0, 0, 0], chats: 100, chars: 400_000 }]),
  aiBreakdown: [{ ai: "chatgpt", name: "ChatGPT", chatsSaved: 600, memorySent: 90, tokensSaved: 1_200_000, chatSaveP50Ms: 900, extractPerChatP50Ms: 1500 }],
};

export const RETENTION: RetentionPayload = {
  range: "30d",
  weeks: 26,
  needsMigration: false,
  summary: toRetentionSummary({
    from: "2026-11-05",
    to: "2026-12-04",
    accounts: {
      d1: { eligible: 4, kept: 1, keptAfter: 2, rate: 0.25, rateAfter: 0.5 },
      d7: { eligible: 3, kept: 1, keptAfter: 1, rate: 0.3333, rateAfter: 0.3333 },
      d30: { eligible: 0, kept: 0, keptAfter: 0, rate: null, rateAfter: null },
    },
    joins: 35,
    deleted: 2,
    churned: 5,
    resurrected: 1,
    quickRatio: 5.14,
  }),
  cohorts: [
    { cohort: "2026-11-09", size: 10, active: [10, 6, 4], shares: [1, 0.6, 0.4] },
    { cohort: "2026-11-16", size: 8, active: [8, 5], shares: [1, 0.625] },
  ],
  weekly: [{ week: "2026-11-30", joins: 9, deleted: 1, uninstalled: 2, wentInactive: 3, resurrected: 1, netAccounts: 8, netActive: 7, retainedUsers: 40, usesPerRetained: 6.5, installs: 12, uninstalls: 2, installsAlive: 200, uninstallRate: 0.01 }],
  reasons: [{ reason: "not_useful", label: "Not useful", uninstalls: 3, withNote: 1 }],
  notes: [{ at: "2026-12-01T10:00:00Z", reason: "other", label: "Other", note: "A note a person typed." }],
};

export const STATISTICS: StatisticsPayload = {
  totals: { accounts: 312, organizations: 6, costMicros: 900_000_000, tokensUsed: 50_000_000, tokensSaved: 9_000_000, memories: 4000, chats: 2500, contextImports: 1400, transfers: 200, extractions: 300, coriChats: 50, actionRuns: 20, storageBytes: 52_428_800 },
  daily: [],
  topAccounts: [{ id: "a", name: "maya_collins", tokensSaved: 400_000 }],
  topOrgs: [{ id: "o", name: "Fernhill Creative", tokensSaved: 1_500_000 }],
} as unknown as StatisticsPayload;

const zero = { accounts: 0, sharing: 0, activeToday: 0, active7d: 0, active30d: 0, signUps: 0, chatsSaved: 0, memorySent: 0, tokensSent: 0, tokensSaved: 0, aiRequests: 0, aiTokens: 0, aiCostMicros: 0 };
export const ACTIVITY: ActivityPayload = {
  ready: true,
  range: { key: "30d", days: 30, from: "2026-11-05", to: "2026-12-04", beforeFrom: "2026-10-06", beforeTo: "2026-11-04" },
  tz: "UTC",
  totals: { ...zero, accounts: 312, sharing: 280, activeToday: 41, active7d: 130, active30d: 220, signUps: 35, chatsSaved: 900, aiCostMicros: 61_250_000 },
  before: { ...zero, signUps: 28, chatsSaved: 700, aiCostMicros: 50_000_000 },
  year: [
    { date: "2026-10-01", chatsSaved: 9, memorySent: 1, tokensSent: 10, tokensSaved: 5, uses: 10, activeAccounts: 3, signUps: 1, aiRequests: 4, aiTokens: 100, aiCostMicros: 10_000 },
    { date: "2026-12-04", chatsSaved: 25, memorySent: 4, tokensSent: 900, tokensSaved: 400, uses: 40, activeAccounts: 40, signUps: 1, aiRequests: 30, aiTokens: 90_000, aiCostMicros: 1_750_000 },
  ],
  peak: [],
  breakdown: [{ direction: "in", kind: "chat_save", ai: "claude", uses: 300, tokensSent: 0, tokensSaved: 0 }],
} as unknown as ActivityPayload;


const site = { views: 1200, uniqueVisitors: 640, sessions: 1200, conversions: 48, conversionRate: 0.04, avgSeconds: 52, medianSeconds: 31, totalSeconds: 62400, avgScroll: 58 };
export const ANALYTICS = {
  window: { days: 30, tz: "UTC", since: "2026-11-04T10:00:00Z", until: "2026-12-04T10:00:00Z" },
  scope: null,
  lifetimeViews: 9100,
  totals: site,
  last24h: { ...site, views: 61, uniqueVisitors: 40 },
  previous24h: { ...site, views: 55 },
  daily: [{ date: "2026-12-04", views: 61, uniques: 40, conversions: 3, avgSeconds: 47 }],
  hourly: [{ hour: 9, views: 7, uniques: 6, conversions: 0 }],
  pages: [{ path: "/", label: "Home", views: 700, uniques: 420, avgSeconds: 40, avgScroll: 61, conversions: 30, conversionRate: 0.0429, sectionCount: 6, topSection: null }],
  pageOptions: [],
  sections: [],
  clicks: [{ label: "Add to Chrome", kind: "cta", path: "/", count: 44 }],
  outbound: [{ href: "https://chromewebstore.google.com/", host: "chromewebstore.google.com", label: "Add to Chrome", count: 30 }],
  geo: { countries: [{ code: "NL", label: "NL", views: 300, uniques: 160, conversions: 9, avgSeconds: 50, share: 0.25 }], regions: [], cities: [], placedViews: 1100, unplacedViews: 100 },
  audience: "human",
  devices: [{ key: "desktop", label: "desktop", views: 900, uniques: 470, share: 0.75 }],
  browsers: [{ key: "Chrome", label: "Chrome", views: 1000, uniques: 520, share: 0.8333 }],
  operatingSystems: [{ key: "macOS", label: "macOS", views: 600, uniques: 300, share: 0.5 }],
  referrers: [{ key: "", label: "Direct", views: 500, uniques: 300, share: 0.4167 }],
} as unknown as SiteAnalytics;

const PLANS = [
  { id: "free", name: "Free", monthlyLimitMicros: 5_000_000, lifetimeLimitMicros: null, dailyLimitMicros: null, firstBuildLimitMicros: 10_000_000 },
  { id: "ultra", name: "Ultra", monthlyLimitMicros: 100_000_000, lifetimeLimitMicros: null, dailyLimitMicros: 2_000_000, firstBuildLimitMicros: 10_000_000 },
];

export const USERS = {
  ready: true,
  rows: [{ id: "u1", username: "maya_collins", displayName: "Maya Collins", plan: "ultra", status: "active", org: null, createdAt: "2026-10-02T09:00:00Z", lastSeenAt: "2026-12-03T17:20:00Z", devices: 2, monthCostMicros: 0, monthRequests: 0, lifetimeCostMicros: 0, monthlyLimitMicros: null, lifetimeLimitMicros: null, dailyLimitMicros: null, firstBuildLimitMicros: null, firstBuildAt: null, tokensSaved: 0, memoryBytes: 0, shareUsage: true, chatsSaved: 120, memorySent: 30, tokensSent: 40_000, aiTokens: 90_000, periodCostMicros: 3_210_000 }],
  next: null,
  sort: "spend",
  window: "30d",
  query: "",
  counts: { accounts: 312, suspended: 2, liveDevices: 410, monthCostMicros: 61_250_000 },
  signups: [{ date: "2026-12-04", count: 3 }],
  plans: PLANS,
} as unknown as UsersPayload;

export const ORGS = { rows: [{ id: "o1", name: "Fernhill Creative", slug: "fernhill-creative", plan: "team", members: 7, tokensSaved: 1_500_000, memories: 900, chats: 600, costMicros: 12_000_000, createdAt: "2026-10-01T00:00:00Z" }], plans: PLANS } as unknown as OrgsPayload;

export const COST = {
  range: "30d",
  from: "2026-11-05",
  daily: [{ date: "2026-11-01", count: 9_000_000 }, { date: "2026-12-04", count: 1_750_000 }],
  monthMicros: 8_400_000,
  todayMicros: 1_750_000,
  byModel: [{ model: "claude-sonnet", requests: 900, inputTokens: 3_000_000, outputTokens: 400_000, cacheWriteTokens: 0, cacheReadTokens: 0, costMicros: 55_000_000 }],
  total: { requests: 900, inputTokens: 3_000_000, outputTokens: 400_000, cacheWriteTokens: 0, cacheReadTokens: 0, costMicros: 55_000_000 },
  accounts: [{ id: "u1", username: "maya_collins", requests: 40, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, costMicros: 3_210_000, tokens: 90_000, spend: {} }],
  storageBytes: 52_428_800,
  storageMonthMicros: 1_100,
  yesterdayMicros: 2_500_000,
  lastMonthMicros: 70_000_000,
  lastSameDaysMicros: 7_000_000,
  byKind: [{ kind: "batch_result", label: "Batch results", requests: 100, inputTokens: 1, outputTokens: 1, costMicros: 4_000_000 }],
  kindState: "ok",
  kindFrom: "2026-11-05",
  spent: { micros: 10_750_000, beforeMicros: 9_000_000, firstDay: null },
  chart: {
    from: "2026-11-05",
    to: "2026-12-04",
    days: [{ date: "2026-12-04", count: 1_750_000 }],
    models: [{ model: "claude-sonnet", label: "Claude Sonnet", points: [{ date: "2026-12-04", count: 1_750_000 }] }],
    hours: null,
  },
} as unknown as CostPayload;

export const LIMITS = { plans: PLANS, accounts: 312, firstBuildsUsed: 152, overrides: { monthly: 1, daily: 0, first_build: 0, lifetime: 0 }, ceiling: { micros: 10_000_000, stored: true, enforced: true, reached: 0, near: 3 } } as unknown as LimitsPayload;

export const SECURITY = {
  days: 30,
  daily: [{ date: "2026-12-04", signIns: 20, failures: 2, adminFailures: 0 }],
  counts: { sign_in: 500, sign_in_failed: 31, account_deleted: 2 },
  rlsOff: [],
  memoryViews: [],
  migrated: true,
  recent: [{ at: "2026-12-04T10:00:00Z", kind: "sign_in", ip: "198.51.100.23", account: "maya_collins", route: "/sign-in", reason: null, country: "NL", hits: 1 }],
  ips: [{ ip: "198.51.100.99", hits: 4 }],
  blocks: [{ id: 1, target: "203.0.113.0/24", source: "manual", reason: "card testing", createdAt: "2026-12-01T00:00:00Z", expiresAt: null, liftedAt: null, live: true }],
  lifts: [],
  you: "198.51.100.7",
} as unknown as SecurityPayload;

export const EMAIL = {
  days: 30,
  setup: { mode: "resend", from: "Coere <hello@coere.ai>", missing: [], webhook: true },
  migrated: true,
  totals: { all: 420, delivered: 400, onTheWay: 5, bounced: 9, complained: 1, failed: 5 },
  byKind: [{ kind: "code", label: "Sign in codes", all: 380, delivered: 365, problems: 10 }],
  byDay: [{ day: "2026-12-04", all: 14, problems: 1 }],
  recent: [{ id: 1, at: "2026-12-04T10:00:00Z", kind: "code", to: "sam.rivera@fernhillcreative.co", status: "delivered", error: null }],
  problems: [],
  domains: { ok: false, reason: "no_key" },
} as unknown as EmailPayload;

export const INVITES = {
  site: "https://www.coere.ai",
  needsMigration: false,
  invites: [
    { id: 1, code: "Zq81SECRETcodeVALUE7xKp", link: "https://www.coere.ai/welcome/Zq81SECRETcodeVALUE7xKp", name: "Julie Moreau", company: null, lang: "en", planId: "premium", grantMonths: null, grantUntil: null, ceilingMicros: null, expiresAt: "2027-01-01T00:00:00Z", maxUses: 1, uses: 1, opens: 3, firstOpenedAt: null, lastOpenedAt: null, adminNote: "met at the fair", note: "Welcome aboard", createdAt: "2026-11-20T00:00:00Z", revokedAt: null, status: "redeemed", redemptions: [] },
    { id: 2, code: "Abc2OTHERcode", link: "https://www.coere.ai/welcome/Abc2OTHERcode", name: "Theo Park", company: null, lang: "en", planId: "premium", grantMonths: 3, grantUntil: null, ceilingMicros: null, expiresAt: "2027-01-01T00:00:00Z", maxUses: 1, uses: 0, opens: 0, firstOpenedAt: null, lastOpenedAt: null, adminNote: null, note: null, createdAt: "2026-11-21T00:00:00Z", revokedAt: null, status: "created", redemptions: [] },
  ],
} as unknown as InvitesPayload;

export const INTERESTED_COUNTS = { developers: 41, connect: 12, teams: 7 };
export const INTERESTED_BY_DAY = { developers: [{ date: "2026-12-04", count: 2 }], connect: [{ date: "2026-12-03", count: 1 }], teams: [] };
