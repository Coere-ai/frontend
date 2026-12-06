"use client";

import { Fragment, useMemo, useState } from "react";

import { Select } from "@/components/ui/select";
import type { EmailPayload } from "@/lib/admin/email";
import { deliveredShare, emailKindLabel } from "@/lib/admin/email-view";
import { maskEmail } from "@/lib/email/campaign/audience";
import { OUTBOUND_STATUS_LABEL, OUTBOUND_STATUSES, type OutboundRow } from "@/lib/email/campaign/outbound";
import type { OutboundPayload } from "@/lib/email/campaign/outbound-load";
import type { CampaignTotals } from "@/lib/email/campaign/server";
import { whole } from "@/lib/dashboard/format";
import { MultiLineChart } from "@/stats/charts/multi-line-chart";
import { Disclosure, PlusMinus, StatusDot, type DotTone } from "@/stats/panel/parts";
import { bodyCellClass, Framed, headCellClass, Kpi, Section, Segmented, StatList, Table } from "@/stats/panel/ui";

import { fieldClass, fieldStyle } from "../controls";
import { useAdminData } from "../use-admin-data";

import { CampaignFunnel } from "./campaign-funnel";

/**
 * The Outbound tab: every email the site sent, codes and campaigns. The
 * headline figures and the chart by day, each campaign's totals and rates,
 * then the list itself with filters and search. Addresses are masked until
 * clicked; a row opens to show each status and when it came.
 */

const KINDS = [
  { value: "all", label: "All" },
  { value: "campaign", label: "Campaigns" },
  { value: "account", label: "Account email" },
];

const STATUS_OPTIONS = [
  { value: "all", label: "Any status" },
  { value: "problems", label: "Bounced, spam or not sent" },
  ...OUTBOUND_STATUSES.map((s) => ({ value: s, label: OUTBOUND_STATUS_LABEL[s] })),
];

const muted = "text-[12px] text-[color:var(--color-muted)]";

const when = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
};
const statusLabel = (s: string) => OUTBOUND_STATUS_LABEL[s as keyof typeof OUTBOUND_STATUS_LABEL] ?? s;

/** Statuses that mean the email never reached the inbox. */
const PROBLEM = new Set(["bounced", "complained", "failed"]);

/** Each status as a dot: red never arrived, green arrived, blue on its way. */
function toneOf(status: string): DotTone {
  if (PROBLEM.has(status)) return "negative";
  if (status === "delivered" || status === "opened" || status === "clicked") return "positive";
  if (status === "queued" || status === "sent" || status === "sending") return "accent";
  return "muted";
}

function CampaignCard({ c, onFilter }: { c: CampaignTotals; onFilter: () => void }) {
  const state = c.status === "sending" ? "Sending" : c.status === "paused" ? "Paused" : c.status === "cancelled" ? "Stopped" : "Sent";
  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-xl border p-5" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="truncate text-[14px] font-medium text-[color:var(--color-ink)]">{c.name}</h4>
          <p className="mt-0.5 truncate text-[12px] text-[color:var(--color-muted)]">
            {state} {when(c.createdAt)}. {c.audienceLabel}.
          </p>
        </div>
        <button type="button" onClick={onFilter} className="shrink-0 text-[12px] text-[color:var(--color-muted)] underline-offset-2 hover:text-[color:var(--color-ink)] hover:underline">
          Its emails
        </button>
      </header>
      <p className="text-[13px] text-[color:var(--color-ink)] tabular-nums">
        <span className="text-[22px] font-medium">{whole(c.sent)}</span> <span className="text-[color:var(--color-muted)]">sent of {whole(c.recipients)}</span>
        {c.failed ? <span className="text-[color:var(--color-muted)]">, {whole(c.failed)} not sent</span> : null}
      </p>
      <CampaignFunnel campaign={c} />
    </article>
  );
}

function Recipient({ email }: { email: string }) {
  const [shown, setShown] = useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setShown((s) => !s);
      }}
      className="font-mono text-[12px] whitespace-nowrap text-[color:var(--color-ink)] underline-offset-4 hover:underline"
      title={shown ? "Hide the address" : "Show the address"}
      aria-label={shown ? `${email}, hide` : "Masked address, show it"}
    >
      {shown ? email : maskEmail(email)}
    </button>
  );
}

/** Where an email came from, in a few words. */
const from = (r: OutboundRow) => (r.campaign ? `Campaign: ${r.campaign}` : r.kind === "campaign_check" ? "Check copy" : "Account email");

function OutboundTable({ rows }: { rows: OutboundRow[] }) {
  const [open, setOpen] = useState<number | null>(null);
  // Opens and clicks are counted for campaigns only; the columns show when a row on the page has any.
  const engaged = rows.some((r) => r.opens || r.clicks);
  const head = ["When", "To", "Email", "Status", ...(engaged ? ["Opens", "Clicks"] : [])];
  return (
    <div className="overflow-x-auto rounded-xl border" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <table className="w-full text-[13px]">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`${headCellClass} whitespace-nowrap ${i >= 4 ? "text-right" : "text-left"}`}>
                {h}
              </th>
            ))}
            <th aria-label="Open" className={headCellClass} />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const last = r.events[r.events.length - 1];
            const isOpen = open === r.id;
            return (
              <Fragment key={r.id}>
                <tr
                  className="cursor-pointer border-t transition-colors hover:bg-[color:var(--color-canvas-soft)]"
                  style={{ borderColor: "var(--color-rule-subtle)" }}
                  onClick={() => setOpen(isOpen ? null : r.id)}
                  aria-expanded={isOpen}
                >
                  <td className={`${bodyCellClass} whitespace-nowrap text-[color:var(--color-muted)] tabular-nums`}>{when(r.at)}</td>
                  <td className={bodyCellClass}>
                    <Recipient email={r.to} />
                  </td>
                  {/* A campaign shows its subject; an account email its kind, since its subject holds a code and is never kept. Where it came from shows when the row opens. */}
                  <td className={`${bodyCellClass} max-w-[420px]`} title={from(r)}>
                    <span className="block truncate text-[color:var(--color-ink)]">{r.subject ?? emailKindLabel(r.kind)}</span>
                  </td>
                  <td className={`${bodyCellClass} whitespace-nowrap`} title={last ? when(last.at) : undefined}>
                    <StatusDot tone={toneOf(r.status)}>{statusLabel(r.status)}</StatusDot>
                  </td>
                  {engaged ? (
                    <>
                      <td className={`${bodyCellClass} text-right text-[color:var(--color-ink)] tabular-nums`}>{r.opens || ""}</td>
                      <td className={`${bodyCellClass} text-right text-[color:var(--color-ink)] tabular-nums`}>{r.clicks || ""}</td>
                    </>
                  ) : null}
                  <td className="w-10 py-3 pr-4 text-right text-[color:var(--color-ink)]">
                    <PlusMinus open={isOpen} />
                  </td>
                </tr>
                {isOpen ? (
                  <tr style={{ background: "var(--color-canvas-soft)" }}>
                    <td colSpan={head.length + 1} className="px-4 py-3">
                      <ol className="flex flex-wrap gap-x-6 gap-y-1.5">
                        <li className={muted}>
                          <span className="text-[color:var(--color-ink)]">{from(r)}</span>
                        </li>
                        <li className={muted}>
                          Made <span className="text-[color:var(--color-ink)] tabular-nums">{when(r.at)}</span>
                        </li>
                        {r.events.map((e) => (
                          <li key={e.status} className={muted}>
                            {statusLabel(e.status)} <span className="text-[color:var(--color-ink)] tabular-nums">{when(e.at)}</span>
                          </li>
                        ))}
                        {r.error ? <li className={muted}>Why: <span className="text-[color:var(--color-ink)]">{r.error}</span></li> : null}
                      </ol>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function OutboundTab({ data, days }: { data: EmailPayload; days: string }) {
  const [kind, setKind] = useState("all");
  const [status, setStatus] = useState("all");
  const [campaign, setCampaign] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ kind, status, days, page: String(page), ...(campaign !== "all" ? { campaign } : {}), ...(q.trim() ? { q: q.trim() } : {}) });
  const out = useAdminData<OutboundPayload>(`/api/admin/email/outbound?${params}`);

  const chart = useMemo(() => {
    const label = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
    return {
      labels: data.byDay.map((d) => label(d.day)),
      series: [
        { id: "all", label: "Emails", color: "var(--color-series-1)", values: data.byDay.map((d) => d.all) },
        { id: "problems", label: "Bounced or not sent", color: "var(--color-series-2)", values: data.byDay.map((d) => d.problems) },
      ],
    };
  }, [data]);

  const share = deliveredShare(data.totals);
  const campaigns = out.data?.campaigns ?? [];
  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  return (
    <div className="space-y-8">
      <section aria-label="Totals" className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Kpi label="Emails" value={whole(data.totals.all)} />
          <Kpi label="Delivered share" value={share === null ? "None yet" : `${share}%`} />
          <Kpi label="Bounced" value={whole(data.totals.bounced)} />
          <Kpi label="Not sent" value={whole(data.totals.failed)} />
        </div>
        <Disclosure summary="More figures">
          <StatList
            items={[
              { label: "Delivered", value: whole(data.totals.delivered) },
              { label: "On the way", value: whole(data.totals.onTheWay) },
            ]}
          />
        </Disclosure>
      </section>

      {out.data?.needsMigration ? <p role="note" className="text-[13px] text-[color:var(--color-ink)]">Campaigns, opens and clicks show once migration 20261211000000_admin_round has run.</p> : null}

      {campaigns.length > 0 ? (
        <Section title="Campaigns" def="Rates are of the emails sent. Opens are approximate: Apple Mail opens every image for privacy, and other apps block images until asked.">
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {campaigns.slice(0, 6).map((c) => (
              <CampaignCard key={c.id} c={c} onFilter={() => {
                setCampaign(c.id);
                setKind("campaign");
                setPage(1);
                document.getElementById("section-outbound")?.scrollIntoView({ behavior: "smooth", block: "start" });
              }} />
            ))}
          </div>
        </Section>
      ) : null}

      {data.byDay.length > 0 ? (
        <Section title="Emails by day">
          <Framed>
            <MultiLineChart labels={chart.labels} series={chart.series} type="bar" switchable={false} height={220} legend />
          </Framed>
        </Section>
      ) : null}

      <Section title="By kind">
        <Table
          head={["Kind", "Emails", "Delivered", "Bounced or not sent"]}
          empty="No email sent in this window."
          rows={data.byKind.map((k) => [k.label, whole(k.all), whole(k.delivered), whole(k.problems)])}
        />
      </Section>

      <Section
        title="Outbound"
        control={<Segmented value={kind} onChange={reset(setKind)} options={KINDS} />}
      >
        <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px_240px]">
          <input
            type="search"
            aria-label="Search by address or subject"
            placeholder="Search by address or subject"
            value={q}
            onChange={(e) => reset(setQ)(e.target.value)}
            className={fieldClass}
            style={fieldStyle}
          />
          <Select tone="panel" aria-label="Status" value={status} onChange={reset(setStatus)} options={STATUS_OPTIONS} />
          <Select tone="panel" aria-label="Campaign" value={campaign} onChange={reset(setCampaign)} options={[{ value: "all", label: "Any campaign" }, ...campaigns.map((c) => ({ value: c.id, label: c.name, description: when(c.createdAt) }))]} />
        </div>
        {out.data && out.data.rows.length > 0 ? <OutboundTable rows={out.data.rows} /> : <Table head={["To"]} rows={[]} empty={out.data ? "No email matches in this window." : "Loading…"} />}
        {out.data && out.data.pages > 1 ? (
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className={muted}>
              {whole((page - 1) * 50 + 1)} to {whole(Math.min(page * 50, out.data.total))} of {whole(out.data.total)}
            </p>
            <div className="flex gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="h-8 rounded-lg border px-3 text-[13px] transition-colors hover:bg-[color:var(--color-raised)] disabled:opacity-40" style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)", color: "var(--color-ink)" }}>
                Newer
              </button>
              <button type="button" disabled={page >= out.data.pages} onClick={() => setPage((p) => p + 1)} className="h-8 rounded-lg border px-3 text-[13px] transition-colors hover:bg-[color:var(--color-raised)] disabled:opacity-40" style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)", color: "var(--color-ink)" }}>
                Older
              </button>
            </div>
          </div>
        ) : null}
      </Section>

    </div>
  );
}
