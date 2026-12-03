/**
 * The Growth page's data (docs/accounts.md 17), from the readers of
 * migration 20261210000000_growth, as typed payloads. Every figure is a
 * count, tokens, seconds or micro dollars; shares are fractions (0.5 is
 * half), or null when there is nothing to divide by. Nothing here names a
 * chat, a memory or an email. Pure, so the tests pin each mapping.
 */

import { aiName } from "./activity";
import { num } from "./totals";

type Row = Record<string, unknown>;

/** A share or a value that may be missing: null stays null. */
export const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown): string => (typeof v === "string" ? v : v === null || v === undefined ? "" : String(v));
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
/** A date column as YYYY-MM-DD, whether it came as a date or a timestamp. */
export const day = (v: unknown): string => str(v).slice(0, 10);
const obj = (v: unknown): Row => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Row) : {});

// The summary -----------------------------------------------------------------------

export interface GrowthSummary {
  from: string;
  to: string;
  /** Accounts at the end of the range: confirmed sign ups less deleted accounts. */
  usersTotal: number;
  usersAtStart: number;
  newUsers: number;
  week: { newUsers: number; previous: number; growth: number | null; usersTotal: number; usersWeekAgo: number; baseGrowth: number | null };
  lastMonth: { month: string; newUsers: number; previous: number; growth: number | null };
  thisMonth: { month: string; days: number; newUsers: number; sameDaysLastMonth: number; growth: number | null };
  /** (end / start) ^ (1 / months) - 1 over the range's full months; null with fewer than two. */
  compound: { firstMonth: string | null; lastMonth: string | null; months: number; start: number | null; end: number | null; rate: number | null };
  activation: { eligible: number; activated: number; rate: number | null };
  invites: { created: number; opened: number; redeemed: number; openRate: number | null; redeemRate: number | null };
  referrals: { linksShared: number; linkOpens: number; signups: number; blocked: number; qualified: number; rewards: number; creditPaidMicros: number; viral: number | null };
  /** Active: at least one feature use that UTC day (people who share usage statistics). */
  active: { day: string; dau: number; wau: number; mau: number; dauMau: number | null };
  /** Seen: Coere reached coere.ai (everyone). */
  seen: { day: number; week: number; month: number };
  usage: { chatsSaved: number; memoriesBuilt: number; contextImports: number; transfers: number };
  tokens: { ai: number; aiCostMicros: number; saved: number; original: number; timeSavedSeconds: number };
  costPerSeen: { month: string; costMicros: number; seen: number; perSeenMicros: number | null };
  /** Approximate: an operator's reset of a first build moves it. */
  firstBuildCost: { accounts: number; avgMicros: number | null };
}

export function toGrowthSummary(raw: unknown): GrowthSummary {
  const s = obj(raw);
  const w = obj(s.week);
  const lm = obj(s.lastMonth);
  const tm = obj(s.thisMonth);
  const c = obj(s.compound);
  const a = obj(s.activation);
  const i = obj(s.invites);
  const r = obj(s.referrals);
  const ac = obj(s.active);
  const se = obj(s.seen);
  const u = obj(s.usage);
  const t = obj(s.tokens);
  const cp = obj(s.costPerSeen);
  const fb = obj(s.firstBuildCost);
  return {
    from: day(s.from),
    to: day(s.to),
    usersTotal: num(s.usersTotal),
    usersAtStart: num(s.usersAtStart),
    newUsers: num(s.newUsers),
    week: { newUsers: num(w.newUsers), previous: num(w.previous), growth: numOrNull(w.growth), usersTotal: num(w.usersTotal), usersWeekAgo: num(w.usersWeekAgo), baseGrowth: numOrNull(w.baseGrowth) },
    lastMonth: { month: day(lm.month), newUsers: num(lm.newUsers), previous: num(lm.previous), growth: numOrNull(lm.growth) },
    thisMonth: { month: day(tm.month), days: num(tm.days), newUsers: num(tm.newUsers), sameDaysLastMonth: num(tm.sameDaysLastMonth), growth: numOrNull(tm.growth) },
    compound: {
      firstMonth: strOrNull(c.firstMonth) && day(c.firstMonth),
      lastMonth: strOrNull(c.lastMonth) && day(c.lastMonth),
      months: num(c.months),
      start: numOrNull(c.start),
      end: numOrNull(c.end),
      rate: numOrNull(c.rate),
    },
    activation: { eligible: num(a.eligible), activated: num(a.activated), rate: numOrNull(a.rate) },
    invites: { created: num(i.created), opened: num(i.opened), redeemed: num(i.redeemed), openRate: numOrNull(i.openRate), redeemRate: numOrNull(i.redeemRate) },
    referrals: {
      linksShared: num(r.linksShared),
      linkOpens: num(r.linkOpens),
      signups: num(r.signups),
      blocked: num(r.blocked),
      qualified: num(r.qualified),
      rewards: num(r.rewards),
      creditPaidMicros: num(r.creditPaidMicros),
      viral: numOrNull(r.viral),
    },
    active: { day: day(ac.day), dau: num(ac.dau), wau: num(ac.wau), mau: num(ac.mau), dauMau: numOrNull(ac.dauMau) },
    seen: { day: num(se.day), week: num(se.week), month: num(se.month) },
    usage: { chatsSaved: num(u.chatsSaved), memoriesBuilt: num(u.memoriesBuilt), contextImports: num(u.contextImports), transfers: num(u.transfers) },
    tokens: { ai: num(t.ai), aiCostMicros: num(t.aiCostMicros), saved: num(t.saved), original: num(t.original), timeSavedSeconds: num(t.timeSavedSeconds) },
    costPerSeen: { month: day(cp.month), costMicros: num(cp.costMicros), seen: num(cp.seen), perSeenMicros: numOrNull(cp.perSeenMicros) },
    firstBuildCost: { accounts: num(fb.accounts), avgMicros: numOrNull(fb.avgMicros) },
  };
}

// The series ------------------------------------------------------------------------

export interface GrowthPoint {
  /** The bucket's first day: the day, the Monday or the first of the month. */
  bucket: string;
  newUsers: number;
  deleted: number;
  /** At the bucket's last day in the range. */
  usersTotal: number;
  signupsInvite: number;
  signupsReferral: number;
  signupsOrganic: number;
  installs: number;
  uninstalls: number;
  /** At the bucket's last day. */
  dau: number;
  wau: number;
  mau: number;
  /** The active_counts row of the same grain. */
  seen: number;
  chatsSaved: number;
  memoriesBuilt: number;
  contextImports: number;
  transfers: number;
  aiTokens: number;
  aiCostMicros: number;
  tokensSaved: number;
  originalTokens: number;
  timeSavedSeconds: number;
  creditMicros: number;
}

export function toGrowthSeries(rows: readonly Row[] | null | undefined): GrowthPoint[] {
  return (rows ?? []).map((r) => ({
    bucket: day(r.bucket),
    newUsers: num(r.new_users),
    deleted: num(r.deleted),
    usersTotal: num(r.users_total),
    signupsInvite: num(r.signups_invite),
    signupsReferral: num(r.signups_referral),
    signupsOrganic: num(r.signups_organic),
    installs: num(r.installs),
    uninstalls: num(r.uninstalls),
    dau: num(r.dau),
    wau: num(r.wau),
    mau: num(r.mau),
    seen: num(r.seen),
    chatsSaved: num(r.chats_saved),
    memoriesBuilt: num(r.memories_built),
    contextImports: num(r.context_imports),
    transfers: num(r.transfers),
    aiTokens: num(r.ai_tokens),
    aiCostMicros: num(r.ai_cost_micros),
    tokensSaved: num(r.tokens_saved),
    originalTokens: num(r.original_tokens),
    timeSavedSeconds: num(r.time_saved_seconds),
    creditMicros: num(r.credit_micros),
  }));
}

// Sources and the funnel ------------------------------------------------------------------

export type SignupSource = "invite" | "referral" | "organic";

export interface SourceRow {
  source: SignupSource;
  /** Null when the link named none: shown as "None". */
  utmSource: string | null;
  signups: number;
}

export function toSources(rows: readonly Row[] | null | undefined): SourceRow[] {
  return (rows ?? []).map((r) => ({ source: str(r.source) as SignupSource, utmSource: strOrNull(r.utm_source), signups: num(r.signups) }));
}

/** Sign ups by utm source, across every source, most first. */
export function byUtmSource(rows: readonly SourceRow[]): { utmSource: string | null; signups: number }[] {
  const by = new Map<string | null, number>();
  for (const r of rows) by.set(r.utmSource, (by.get(r.utmSource) ?? 0) + r.signups);
  return [...by.entries()].map(([utmSource, signups]) => ({ utmSource, signups })).sort((a, b) => b.signups - a.signups || String(a.utmSource ?? "~").localeCompare(String(b.utmSource ?? "~")));
}

export const FUNNEL_LABEL: Record<string, string> = {
  site_visitors: "Site visitors",
  installs: "Installs reported",
  signups_started: "Sign ups started",
  accounts_made: "Accounts made",
  extension_connected: "Extension connected",
  first_memory: "First memory built",
  active_day_7: "Active a week later",
};

export interface FunnelStep {
  step: number;
  name: string;
  label: string;
  value: number;
  /** The step's share of the one before. Null for the first two, which count other things (visitors, installs). */
  shareOfPrevious: number | null;
  /** True for steps counted on their own: site visitors and installs reported. */
  ownCount: boolean;
}

export function toFunnel(rows: readonly Row[] | null | undefined): FunnelStep[] {
  const steps = (rows ?? []).map((r) => ({ step: num(r.step), name: str(r.name), value: num(r.value) })).sort((a, b) => a.step - b.step);
  return steps.map((s, i) => {
    const prev = steps[i - 1];
    const ownCount = s.step <= 2;
    return {
      ...s,
      label: FUNNEL_LABEL[s.name] ?? s.name,
      ownCount,
      shareOfPrevious: ownCount || !prev || prev.value === 0 ? null : Math.round((s.value / prev.value) * 1e6) / 1e6,
    };
  });
}

// Timings ---------------------------------------------------------------------------------

export type MeasureKind = "chat_save" | "extract_all" | "memory_build" | "context_import" | "transfer";

export const MEASURE_LABEL: Record<MeasureKind, string> = {
  chat_save: "Chat save",
  extract_all: "Extract all, per chat",
  memory_build: "Memory build, per chat",
  context_import: "Context import",
  transfer: "Chat transfer",
};

export interface TimingRow {
  kind: MeasureKind;
  /** An AI id, or "all" for every AI together. */
  ai: string;
  runs: number;
  /** What an average is per: chats for Extract all and a build, runs for the rest. */
  units: number;
  ms: number;
  avgMs: number | null;
  p50Ms: number | null;
  p90Ms: number | null;
  /** The 12 buckets (TIMING_EDGES_MS in src/lib/growth/savings.ts). */
  hist: number[];
  chats: number;
  chars: number;
  failures: number;
  memories: number;
  firstBuilds: number;
  sourceTokens: number;
  injectedTokens: number;
  tokensMoved: number;
  /** Extract all: failures / (chats + failures). */
  failureShare: number | null;
  /** Chat save: characters per save. */
  charsPerRun: number | null;
  /** Memory build and context import: memories per run. */
  memoriesPerRun: number | null;
  /** Context import: injected tokens / source tokens. */
  compression: number | null;
}

const per = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 100) / 100 : null);

export function toTimings(rows: readonly Row[] | null | undefined): TimingRow[] {
  return (rows ?? []).map((r) => {
    const t = {
      kind: str(r.kind) as MeasureKind,
      ai: str(r.ai),
      runs: num(r.runs),
      units: num(r.units),
      ms: num(r.ms),
      avgMs: numOrNull(r.avg_ms),
      p50Ms: numOrNull(r.p50_ms),
      p90Ms: numOrNull(r.p90_ms),
      hist: Array.isArray(r.hist) && r.hist.length === 12 ? r.hist.map(num) : new Array(12).fill(0),
      chats: num(r.chats),
      chars: num(r.chars),
      failures: num(r.failures),
      memories: num(r.memories),
      firstBuilds: num(r.first_builds),
      sourceTokens: num(r.source_tokens),
      injectedTokens: num(r.injected_tokens),
      tokensMoved: num(r.tokens_moved),
    };
    return {
      ...t,
      failureShare: t.kind === "extract_all" && t.chats + t.failures > 0 ? Math.round((t.failures / (t.chats + t.failures)) * 1e6) / 1e6 : null,
      charsPerRun: t.kind === "chat_save" ? per(t.chars, t.runs) : null,
      memoriesPerRun: t.kind === "memory_build" || t.kind === "context_import" ? per(t.memories, t.runs) : null,
      compression: t.kind === "context_import" && t.sourceTokens > 0 ? Math.round((t.injectedTokens / t.sourceTokens) * 1e6) / 1e6 : null,
    };
  });
}

// By AI site -------------------------------------------------------------------------------

export interface AiBreakdownRow {
  ai: string;
  name: string;
  chatsSaved: number;
  /** Context imports and transfers into a chat on it. */
  memorySent: number;
  tokensSaved: number;
  chatSaveP50Ms: number | null;
  extractPerChatP50Ms: number | null;
}

/** admin_activity_breakdown's rows (grain all) with each AI's p50 timings. Most chats saved first. */
export function toAiBreakdown(breakdown: readonly Row[] | null | undefined, timings: readonly TimingRow[]): AiBreakdownRow[] {
  const by = new Map<string, AiBreakdownRow>();
  const get = (ai: string) => {
    let row = by.get(ai);
    if (!row) {
      row = { ai, name: aiName(ai), chatsSaved: 0, memorySent: 0, tokensSaved: 0, chatSaveP50Ms: null, extractPerChatP50Ms: null };
      by.set(ai, row);
    }
    return row;
  };
  for (const r of breakdown ?? []) {
    const ai = str(r.ai);
    if (!ai) continue;
    const kind = str(r.kind);
    const row = get(ai);
    if (kind === "extract_chat") row.chatsSaved += num(r.uses);
    if (kind === "context_import" || kind === "transfer") row.memorySent += num(r.uses);
    row.tokensSaved += num(r.tokens_saved);
  }
  for (const t of timings) {
    if (!t.ai || t.ai === "all") continue;
    if (t.kind === "chat_save") get(t.ai).chatSaveP50Ms = t.p50Ms;
    if (t.kind === "extract_all") get(t.ai).extractPerChatP50Ms = t.p50Ms;
  }
  return [...by.values()].sort((a, b) => b.chatsSaved - a.chatsSaved || b.memorySent - a.memorySent || a.name.localeCompare(b.name));
}

// Referrals ----------------------------------------------------------------------------------

export const REFERRAL_STATUSES = ["pending", "blocked", "qualified", "rewarded", "expired", "voided"] as const;
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];

export const REFERRAL_STATUS_LABEL: Record<ReferralStatus, string> = {
  pending: "Waiting",
  blocked: "Blocked",
  qualified: "Qualified, no credit",
  rewarded: "Rewarded",
  expired: "Expired",
  voided: "Voided",
};

export const BLOCK_REASON_LABEL: Record<string, string> = {
  self_account: "Same account",
  same_device: "Same browser",
  same_install: "Same install",
  same_network: "Same network",
  referrer_inactive: "Referrer suspended",
};

export interface ReferralRow {
  id: number;
  createdAt: string;
  status: ReferralStatus;
  blockReason: string | null;
  referrerId: string | null;
  referrerUsername: string | null;
  referredId: string | null;
  referredUsername: string | null;
  qualifiedAt: string | null;
  rewardedAt: string | null;
  voidedAt: string | null;
  voidNote: string | null;
}

export function toReferralRows(rows: readonly Row[] | null | undefined): ReferralRow[] {
  return (rows ?? []).map((r) => ({
    id: num(r.id),
    createdAt: str(r.created_at),
    status: str(r.status) as ReferralStatus,
    blockReason: strOrNull(r.block_reason),
    referrerId: strOrNull(r.referrer_id),
    referrerUsername: strOrNull(r.referrer_username),
    referredId: strOrNull(r.referred_id),
    referredUsername: strOrNull(r.referred_username),
    qualifiedAt: strOrNull(r.qualified_at),
    rewardedAt: strOrNull(r.rewarded_at),
    voidedAt: strOrNull(r.voided_at),
    voidNote: strOrNull(r.void_note),
  }));
}

export const readReferralStatus = (raw: string | null | undefined): ReferralStatus | null =>
  (REFERRAL_STATUSES as readonly string[]).includes(raw ?? "") ? (raw as ReferralStatus) : null;
