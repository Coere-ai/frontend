/**
 * The Retention page's data (docs/accounts.md 17), from the readers of
 * migration 20261210000000_growth. Account retention counts live accounts
 * that share usage statistics, the only ones with active days. Shares are
 * fractions, or null when there is nothing to divide by. Pure.
 */

import { day, numOrNull } from "./growth-rows";
import { num } from "./totals";

type Row = Record<string, unknown>;
const obj = (v: unknown): Row => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Row) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : v === null || v === undefined ? "" : String(v));

export interface DayRetention {
  /** Accounts made in the range whose day N has passed. */
  eligible: number;
  /** With an active day on day N exactly (DN). */
  kept: number;
  /** With an active day on day N or after (DN+). */
  keptAfter: number;
  rate: number | null;
  rateAfter: number | null;
}

export interface InstallKept {
  eligible: number;
  kept: number;
  rate: number | null;
}

export interface RetentionSummary {
  from: string;
  to: string;
  d1: DayRetention;
  d7: DayRetention;
  d30: DayRetention;
  installs: { made: number; withAccount: number; withAccountRate: number | null; kept1: InstallKept; kept7: InstallKept; kept30: InstallKept };
  /** Removals in the range against installs alive at its start. A floor: Chrome does not always open the goodbye page. */
  uninstalls: { count: number; withReason: number; aliveAtStart: number; rate: number | null };
  joins: number;
  deleted: number;
  /** Went inactive: an active day, then none in the next 30 days. */
  churned: number;
  /** An active day whose previous one was more than 30 days before. */
  resurrected: number;
  /** (joins + resurrected) / (churned + deleted). Null with no losses yet. */
  quickRatio: number | null;
  firstMemory: { accounts: number; withBuild: number; share: number | null; medianHours: number | null };
  backup: { live: number; syncOn: number; syncShare: number | null; withFile: number; fileShare: number | null };
  lifetime: { goneInactive: number; meanDays: number | null; live: number; meanAgeDays: number | null };
}

const dayRetention = (v: unknown): DayRetention => {
  const d = obj(v);
  return { eligible: num(d.eligible), kept: num(d.kept), keptAfter: num(d.keptAfter), rate: numOrNull(d.rate), rateAfter: numOrNull(d.rateAfter) };
};
const installKept = (v: unknown): InstallKept => {
  const d = obj(v);
  return { eligible: num(d.eligible), kept: num(d.kept), rate: numOrNull(d.rate) };
};

export function toRetentionSummary(raw: unknown): RetentionSummary {
  const s = obj(raw);
  const a = obj(s.accounts);
  const i = obj(s.installs);
  const u = obj(s.uninstalls);
  const f = obj(s.firstMemory);
  const b = obj(s.backup);
  const l = obj(s.lifetime);
  return {
    from: day(s.from),
    to: day(s.to),
    d1: dayRetention(a.d1),
    d7: dayRetention(a.d7),
    d30: dayRetention(a.d30),
    installs: { made: num(i.made), withAccount: num(i.withAccount), withAccountRate: numOrNull(i.withAccountRate), kept1: installKept(i.kept1), kept7: installKept(i.kept7), kept30: installKept(i.kept30) },
    uninstalls: { count: num(u.count), withReason: num(u.withReason), aliveAtStart: num(u.aliveAtStart), rate: numOrNull(u.rate) },
    joins: num(s.joins),
    deleted: num(s.deleted),
    churned: num(s.churned),
    resurrected: num(s.resurrected),
    quickRatio: numOrNull(s.quickRatio),
    firstMemory: { accounts: num(f.accounts), withBuild: num(f.withBuild), share: numOrNull(f.share), medianHours: numOrNull(f.medianHours) },
    backup: { live: num(b.live), syncOn: num(b.syncOn), syncShare: numOrNull(b.syncShare), withFile: num(b.withFile), fileShare: numOrNull(b.fileShare) },
    lifetime: { goneInactive: num(l.goneInactive), meanDays: numOrNull(l.meanDays), live: num(l.live), meanAgeDays: numOrNull(l.meanAgeDays) },
  };
}

export interface Cohort {
  /** The Monday of the sign up week. */
  cohort: string;
  size: number;
  /** Active accounts in week N, for each week that has started; shorter for recent cohorts. */
  active: number[];
  /** The same as shares of the cohort, or null for an empty cohort. */
  shares: (number | null)[];
}

/** admin_retention_cohorts' rows as one row per cohort, oldest first. */
export function toCohorts(rows: readonly Row[] | null | undefined): Cohort[] {
  const by = new Map<string, Cohort>();
  for (const r of rows ?? []) {
    const c = day(r.cohort);
    const n = num(r.week_n);
    let cohort = by.get(c);
    if (!cohort) {
      cohort = { cohort: c, size: num(r.size), active: [], shares: [] };
      by.set(c, cohort);
    }
    cohort.active[n] = num(r.active);
  }
  return [...by.values()]
    .sort((a, b) => a.cohort.localeCompare(b.cohort))
    .map((c) => {
      const active = Array.from({ length: c.active.length }, (_, i) => c.active[i] ?? 0);
      return { ...c, active, shares: active.map((n) => (c.size > 0 ? Math.round((n / c.size) * 1e6) / 1e6 : null)) };
    });
}

export interface RetentionWeek {
  /** The Monday. */
  week: string;
  joins: number;
  deleted: number;
  /** Accounts whose last live install was removed that week. */
  uninstalled: number;
  wentInactive: number;
  resurrected: number;
  /** joins less deleted. */
  netAccounts: number;
  /** joins and resurrected less went inactive. */
  netActive: number;
  retainedUsers: number;
  usesPerRetained: number | null;
  installs: number;
  uninstalls: number;
  installsAlive: number;
  /** uninstalls / installs alive at the week's start. */
  uninstallRate: number | null;
}

export function toRetentionWeeks(rows: readonly Row[] | null | undefined): RetentionWeek[] {
  return (rows ?? []).map((r) => {
    const uninstalls = num(r.uninstalls);
    const alive = num(r.installs_alive);
    return {
      week: day(r.week),
      joins: num(r.joins),
      deleted: num(r.deleted),
      uninstalled: num(r.uninstalled),
      wentInactive: num(r.went_inactive),
      resurrected: num(r.resurrected),
      netAccounts: num(r.net_accounts),
      netActive: num(r.net_active),
      retainedUsers: num(r.retained_users),
      usesPerRetained: numOrNull(r.uses_per_retained),
      installs: num(r.installs),
      uninstalls,
      installsAlive: alive,
      uninstallRate: alive > 0 ? Math.round((uninstalls / alive) * 1e6) / 1e6 : null,
    };
  });
}

/** The goodbye form's choices, as the admin reads them. */
export const UNINSTALL_REASON_LABEL: Record<string, string> = {
  did_not_use: "Did not use it enough",
  not_working: "Did not work on their AI",
  privacy: "Worried about privacy",
  slow: "Slowed the browser",
  switched: "Uses something else",
  other: "Something else",
  none: "No reason given",
};

export interface ReasonRow {
  reason: string;
  label: string;
  uninstalls: number;
  withNote: number;
}

export function toReasons(rows: readonly Row[] | null | undefined): ReasonRow[] {
  return (rows ?? []).map((r) => {
    const reason = str(r.reason) || "none";
    return { reason, label: UNINSTALL_REASON_LABEL[reason] ?? reason, uninstalls: num(r.uninstalls), withNote: num(r.with_note) };
  });
}

export interface NoteRow {
  at: string | null;
  reason: string | null;
  label: string;
  note: string;
}

export function toNotes(rows: readonly Row[] | null | undefined): NoteRow[] {
  return (rows ?? []).map((r) => {
    const reason = typeof r.reason === "string" ? r.reason : null;
    return { at: typeof r.at === "string" ? r.at : null, reason, label: UNINSTALL_REASON_LABEL[reason ?? "none"] ?? "", note: str(r.note) };
  });
}
