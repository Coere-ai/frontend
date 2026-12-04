import "server-only";

import { readRange } from "@/lib/admin/activity";
import { loadCost } from "@/lib/admin/cost-load";
import { loadEmail } from "@/lib/admin/email";
import { loadGrowth } from "@/lib/admin/growth";
import { growthDates, type GrowthRange } from "@/lib/admin/growth-range";
import { INTEREST_LISTS } from "@/lib/admin/interest-lists";
import { loadInterested } from "@/lib/admin/interested";
import { loadInvites } from "@/lib/admin/invites";
import { loadLimits } from "@/lib/admin/limits-load";
import { loadOrgs } from "@/lib/admin/orgs";
import { loadRetention } from "@/lib/admin/retention";
import { loadSecurity } from "@/lib/admin/security";
import { loadActivity, loadStatistics } from "@/lib/admin/statistics";
import { loadUsers } from "@/lib/admin/users";
import { loadSiteAnalytics } from "@/lib/analytics/query";
import { supabase } from "@/lib/supabase";

import { buildReport, exportPageLabel, scopePages, type ExportPage, type ExportScope, type PageBlock, type Report, type ReportTable } from "./report";
import { analyticsTables, customTables, emailTables, growthTables, interestedTables, limitsTables, organizationsTables, retentionTables, securityTables, spendingTables, statisticsTables, usersTables } from "./tables";

/**
 * Reads what one export needs, with the readers the pages themselves use,
 * and builds the report. A page whose reader fails is left out with a note,
 * so one broken reader never costs the rest. Each page keeps the period it
 * can read: the range where it has one, else as of now.
 */

/** A page read as of now still has its by day tables follow the range. */
const byDaySpan = (tables: ReportTable[], span: string) => tables.map((t) => (/by day$/.test(t.section) ? { ...t, period: span } : t));

const DAYS: Record<GrowthRange, number> = { "7d": 7, "30d": 30, "90d": 90, "12m": 365, all: 400 };

async function planCounts(ids: string[]): Promise<Record<string, number>> {
  const db = supabase();
  const out: Record<string, number> = {};
  await Promise.all(
    ids.map(async (id) => {
      const { count, error } = await db.from("profiles").select("id", { count: "exact", head: true }).eq("plan_id", id);
      if (!error) out[id] = count ?? 0;
    }),
  );
  return out;
}

export async function loadReport(scope: ExportScope, range: GrowthRange, now = Date.now()): Promise<Report> {
  const d = growthDates(range, now);
  const span = `${d.from ?? "the first account"} to ${d.to}`;
  const asOf = `as of ${d.to}`;
  const days = DAYS[range];
  const shortDays = Math.min(90, days);
  const shortSpan = days > 90 ? `the last 90 days to ${d.to}` : span;

  const build: Record<ExportPage, () => Promise<PageBlock>> = {
    statistics: async () => {
      const [stats, act] = await Promise.all([loadStatistics(), loadActivity(readRange(range === "all" ? "12m" : range), "UTC", now)]);
      return { page: "statistics", tables: statisticsTables(stats, act), period: act.ready ? `${act.range.from} to ${act.range.to}` : asOf, notes: range === "all" ? ["Statistics has no all time range; its activity tables cover the last 12 months."] : [] };
    },
    analytics: async () => ({
      page: "analytics",
      tables: analyticsTables((await loadSiteAnalytics(days, "UTC", "human", null)).analytics),
      period: `the last ${days} days to ${d.to}`,
      notes: range === "all" ? ["Analytics reads at most 400 days."] : [],
    }),
    users: async () => {
      const u = await loadUsers({ sort: "spend", window: range === "all" ? "all" : "30d", query: "", after: null });
      return { page: "users", tables: byDaySpan(usersTables(u, await planCounts(u.plans.map((p) => p.id)), d.from), span), period: asOf, notes: ["Users' counts and plans are as of now; sign ups by day follow the range."] };
    },
    organizations: async () => ({ page: "organizations", tables: organizationsTables(await loadOrgs()), period: asOf }),
    interested: async () => {
      const lists = await Promise.all(INTEREST_LISTS.map((l) => loadInterested(l)));
      const byDay = Object.fromEntries(lists.map((x) => [x.list, x.byDay]));
      return { page: "interested", tables: byDaySpan(interestedTables({ ...lists[0]!.counts }, byDay, d.from), span), period: asOf };
    },
    growth: async () => {
      const g = await loadGrowth(range, undefined, now);
      return { page: "growth", tables: g.needsMigration ? [] : growthTables(g), period: span, notes: g.needsMigration ? ["Growth needs migration 14."] : [] };
    },
    retention: async () => {
      const r = await loadRetention(range, 26, undefined, now);
      return { page: "retention", tables: r.needsMigration ? [] : retentionTables(r), period: span, notes: r.needsMigration ? ["Retention needs migration 14."] : [`Cohorts cover the last ${r.weeks} weeks.`] };
    },
    spending: async () => {
      const cost = await loadCost(days <= 30 ? "30d" : "all");
      return {
        page: "spending",
        tables: spendingTables(cost, d.from),
        period: span,
        notes: [`Spending's split by model and its top accounts cover ${days <= 30 ? "the last 30 days" : "all time"}, the page's own nearest range.`],
      };
    },
    limits: async () => ({ page: "limits", tables: limitsTables(await loadLimits()), period: asOf }),
    security: async () => ({ page: "security", tables: securityTables(await loadSecurity(shortDays)), period: shortSpan }),
    email: async () => ({ page: "email", tables: emailTables(await loadEmail(shortDays)), period: shortSpan }),
    custom: async () => {
      const i = await loadInvites();
      return { page: "custom", tables: i.needsMigration ? [] : customTables(i), period: asOf, notes: i.needsMigration ? ["Invites need migration 14."] : [] };
    },
  };

  const pages = scopePages(scope);
  const notes: string[] = [];
  const blocks = (
    await Promise.all(
      pages.map(async (p) => {
        try {
          return await build[p]();
        } catch (err) {
          console.error(`[admin export] ${p} not read:`, err instanceof Error ? err.message : "unknown");
          notes.push(`${exportPageLabel(p)} could not be read this time and is left out.`);
          return null;
        }
      }),
    )
  ).filter((b): b is PageBlock => b !== null);
  return buildReport({ scope, range, from: d.from, to: d.to, generatedAt: new Date(now).toISOString(), blocks, notes });
}
