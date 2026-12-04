/**
 * The Outbound view's words and filters (docs/admin.md, Emails): every
 * email the site sent, codes and campaigns, with each status and its time.
 * Pure, so the route and the tests share it.
 */

export const OUTBOUND_STATUSES = ["queued", "sent", "delayed", "delivered", "opened", "clicked", "bounced", "complained", "failed"] as const;
export type OutboundStatus = (typeof OUTBOUND_STATUSES)[number];

export const OUTBOUND_STATUS_LABEL: Record<OutboundStatus, string> = {
  queued: "Waiting",
  sent: "Sent",
  delayed: "Delivery delayed",
  delivered: "Delivered",
  opened: "Opened",
  clicked: "Clicked",
  bounced: "Bounced",
  complained: "Marked as spam",
  failed: "Not sent",
};

export const OUTBOUND_KINDS = ["all", "campaign", "account"] as const;
export type OutboundKind = (typeof OUTBOUND_KINDS)[number];

/** The account emails: codes and the rest the site sends on its own. Everything else is a campaign or its check copy. */
export const CAMPAIGN_KINDS = ["campaign", "campaign_check"] as const;

export interface OutboundQuery {
  kind: OutboundKind;
  status: OutboundStatus | "all" | "problems";
  campaign: string | null;
  q: string;
  page: number;
  days: number;
}

export const OUTBOUND_PAGE = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readOutboundQuery(p: URLSearchParams): OutboundQuery {
  const kind = (OUTBOUND_KINDS as readonly string[]).includes(p.get("kind") ?? "") ? (p.get("kind") as OutboundKind) : "all";
  const rawStatus = p.get("status") ?? "all";
  const status = rawStatus === "problems" || (OUTBOUND_STATUSES as readonly string[]).includes(rawStatus) ? (rawStatus as OutboundQuery["status"]) : "all";
  const campaign = UUID.test(p.get("campaign") ?? "") ? p.get("campaign")!.toLowerCase() : null;
  // Search is a plain part of an address or subject; the characters PostgREST filters treat as syntax are dropped.
  const q = (p.get("q") ?? "").replace(/[%,()*\\:"']/g, "").trim().slice(0, 80);
  const page = Math.min(Math.max(1, Math.floor(Number(p.get("page")) || 1)), 2000);
  const days = Math.min(Math.max(1, Math.floor(Number(p.get("days")) || 30)), 90);
  return { kind, status, campaign, q, page, days };
}

export interface OutboundRow {
  id: number;
  at: string;
  kind: string;
  campaignId: string | null;
  campaign: string | null;
  to: string;
  subject: string | null;
  status: string;
  error: string | null;
  opens: number;
  clicks: number;
  /** Each event that came, oldest first, with its time. */
  events: { status: OutboundStatus; at: string }[];
}

const EVENT_COLUMNS: [OutboundStatus, string][] = [
  ["sent", "sent_at"],
  ["delayed", "delayed_at"],
  ["delivered", "delivered_at"],
  ["opened", "opened_at"],
  ["clicked", "clicked_at"],
  ["bounced", "bounced_at"],
  ["complained", "complained_at"],
  ["failed", "failed_at"],
];

/** A row's events in time order, from its *_at columns. */
export function eventsOf(r: Record<string, unknown>): OutboundRow["events"] {
  return EVENT_COLUMNS.filter(([, col]) => typeof r[col] === "string")
    .map(([status, col]) => ({ status, at: r[col] as string }))
    .sort((a, b) => a.at.localeCompare(b.at));
}

/** A rate as a whole percent of a base, or null with no base. */
export function rate(part: number, base: number): number | null {
  return base > 0 ? Math.round((part / base) * 1000) / 10 : null;
}
