import "server-only";

import { supabase } from "@/lib/supabase";

import { CAMPAIGN_KINDS, eventsOf, OUTBOUND_PAGE, type OutboundQuery, type OutboundRow } from "./outbound";
import { campaignTotals, MigrationMissing, MISSING, type CampaignTotals } from "./server";

/**
 * The Outbound view (docs/admin.md, Emails): one page of the email log with
 * its filters, newest first, and the newest campaigns with their totals.
 * Addresses go to the admin's browser whole; the page masks them until
 * clicked. Before migration 20261211000000_admin_round it says so.
 */

export interface OutboundPayload {
  needsMigration: boolean;
  query: OutboundQuery;
  rows: OutboundRow[];
  total: number;
  pages: number;
  campaigns: CampaignTotals[];
}

const COLS = "id, created_at, kind, to_address, subject, status, error, campaign_id, opens, clicks, sent_at, delayed_at, delivered_at, opened_at, clicked_at, bounced_at, complained_at, failed_at";

export async function loadOutbound(query: OutboundQuery): Promise<OutboundPayload> {
  const empty = { query, rows: [], total: 0, pages: 0, campaigns: [] };
  let campaigns: CampaignTotals[];
  try {
    campaigns = await campaignTotals(null, 50);
  } catch (e) {
    if (e instanceof MigrationMissing) return { needsMigration: true, ...empty };
    throw e;
  }
  const since = new Date(Date.now() - query.days * 86_400_000).toISOString();
  const from = (query.page - 1) * OUTBOUND_PAGE;
  let q = supabase().from("email_log").select(COLS, { count: "exact" }).gte("created_at", since);
  if (query.kind === "campaign") q = q.in("kind", [...CAMPAIGN_KINDS]);
  if (query.kind === "account") q = q.not("kind", "in", `(${CAMPAIGN_KINDS.join(",")})`);
  if (query.status === "problems") q = q.in("status", ["bounced", "complained", "failed"]);
  else if (query.status !== "all") q = q.eq("status", query.status);
  if (query.campaign) q = q.eq("campaign_id", query.campaign);
  if (query.q) q = q.or(`to_address.ilike.*${query.q}*,subject.ilike.*${query.q}*`);
  const { data, error, count } = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + OUTBOUND_PAGE - 1);
  if (error) {
    if (MISSING.has(error.code ?? "") || error.code === "42703") return { needsMigration: true, ...empty };
    throw new Error(`outbound read failed (${error.code})`);
  }
  const names = new Map(campaigns.map((c) => [c.id, c.name]));
  const rows = ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: Number(r.id),
    at: String(r.created_at),
    kind: String(r.kind),
    campaignId: (r.campaign_id as string | null) ?? null,
    campaign: r.campaign_id ? (names.get(String(r.campaign_id)) ?? null) : null,
    to: String(r.to_address),
    subject: (r.subject as string | null) ?? null,
    status: String(r.status),
    error: (r.error as string | null) ?? null,
    opens: Number(r.opens) || 0,
    clicks: Number(r.clicks) || 0,
    events: eventsOf(r),
  }));
  const total = count ?? rows.length;
  return { needsMigration: false, query, rows, total, pages: Math.ceil(total / OUTBOUND_PAGE), campaigns };
}
