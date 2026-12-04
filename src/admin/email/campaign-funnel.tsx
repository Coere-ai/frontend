"use client";

import { rate } from "@/lib/email/campaign/outbound";
import type { CampaignTotals } from "@/lib/email/campaign/server";
import { whole } from "@/lib/dashboard/format";

/**
 * One campaign's outcome as a short bar list, in a fixed order: delivered,
 * opened, clicked, bounced and unsubscribed, each as a share of the emails
 * sent, on one shared 0 to 100% scale so the bars compare. One series, so
 * one colour and no legend; every bar carries its count and rate as text,
 * which is the chart's table view. Hovering a row names the count it is
 * of. Opens are approximate (docs/admin.md, Emails).
 */

export function funnelRows(c: CampaignTotals): { label: string; count: number; pct: number | null; note?: string }[] {
  const sent = c.sent;
  return [
    { label: "Delivered", count: c.delivered, pct: rate(c.delivered, sent) },
    { label: "Opened", count: c.opened, pct: rate(c.opened, sent), note: "Approximate" },
    { label: "Clicked", count: c.clicked, pct: rate(c.clicked, sent) },
    { label: "Bounced", count: c.bounced, pct: rate(c.bounced, sent) },
    { label: "Marked as spam", count: c.complained, pct: rate(c.complained, sent) },
    { label: "Unsubscribed", count: c.unsubscribed, pct: rate(c.unsubscribed, sent) },
  ];
}

export function CampaignFunnel({ campaign }: { campaign: CampaignTotals }) {
  const rows = funnelRows(campaign);
  return (
    <div className="grid items-center gap-x-3 gap-y-2.5" style={{ gridTemplateColumns: "max-content minmax(0, 1fr) max-content" }} role="list" aria-label={`${campaign.name}: outcome of ${whole(campaign.sent)} emails sent`}>
      {rows.map((r) => (
        <div key={r.label} role="listitem" className="contents" title={`${whole(r.count)} of ${whole(campaign.sent)} sent${r.note ? ". Opens are approximate." : ""}`}>
          <span className="text-[12px] whitespace-nowrap text-[color:var(--color-ink)]">
            {r.label}
            {r.note ? <span className="text-[color:var(--color-muted-soft)]">*</span> : null}
          </span>
          <div className="h-1.5 overflow-hidden rounded-full bg-[color:var(--color-chart-track)]">
            <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, r.pct ?? 0)}%`, background: "var(--color-series-1)" }} />
          </div>
          <span className="text-right font-mono text-[12px] whitespace-nowrap text-[color:var(--color-ink)] tabular-nums">
            {whole(r.count)} <span className="text-[color:var(--color-muted-soft)]">{r.pct === null ? "" : `${r.pct}%`}</span>
          </span>
        </div>
      ))}
    </div>
  );
}
