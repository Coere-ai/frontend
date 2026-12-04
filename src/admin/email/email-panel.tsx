"use client";

import { useMemo, useState } from "react";

import { sendCheckEmail } from "@/app/(app)/admin/email/actions";
import type { EmailMessageRow, EmailPayload } from "@/lib/admin/email";
import { deliveredShare, emailKindLabel, emailStatusLabel } from "@/lib/admin/email-view";
import { ago, whole } from "@/lib/dashboard/format";
import { MultiLineChart } from "@/stats/charts/multi-line-chart";
import { Kpi, Section, Segmented, Table } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { Button, Card, fieldClass, fieldStyle, Label, Status } from "../controls";
import { useAction } from "../use-action";
import { useAdminData } from "../use-admin-data";
import { useRememberedRange } from "../metrics/range-memory";

const WINDOWS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
];

const LIST_VIEWS = [
  { value: "all", label: "All" },
  { value: "problems", label: "Bounced or not sent" },
];

const muted = "text-[12px] text-[color:var(--color-muted)]";

function messageRows(rows: EmailMessageRow[]): React.ReactNode[][] {
  return rows.map((m) => [
    <span key="to" className="whitespace-nowrap">
      {m.to}
    </span>,
    emailKindLabel(m.kind),
    emailStatusLabel(m.status),
    m.error ?? "",
    ago(m.at),
  ]);
}

/** How the site sends email, in one plain paragraph. */
function SetupLine({ setup }: { setup: EmailPayload["setup"] }) {
  if (setup.mode === "resend") {
    return (
      <p className="text-[13px] text-[color:var(--color-ink)]">
        Sending through Resend from {setup.from}. {setup.webhook ? "Delivery, bounce and spam reports come back from Resend." : "Set RESEND_WEBHOOK_SECRET to see deliveries and bounces here."}
      </p>
    );
  }
  if (setup.mode === "sink") {
    return <p className="text-[13px] text-[color:var(--color-ink)]">This is a local run: emails are kept in a local folder and never sent.</p>;
  }
  return (
    <p role="note" className="text-[13px] text-[color:var(--color-ink)]">
      Email is not set up. Set {setup.missing.join(" and ")} and deploy again. Until then sign up is closed, and sign in works with the password alone.
    </p>
  );
}

function Domains({ domains }: { domains: EmailPayload["domains"] }) {
  if (!domains.ok) {
    const line =
      domains.reason === "send_only_key"
        ? "The API key may only send, so domain status is not shown. A full access key shows it."
        : domains.reason === "no_key"
          ? "Domain status shows once Resend is set up."
          : "Resend did not answer. Domain status shows on the next refresh.";
    return <p className={muted}>{line}</p>;
  }
  return (
    <Table
      head={["Domain", "Status", "Region"]}
      empty="No sending domain yet. Add one in Resend."
      rows={domains.domains.map((d) => [d.name, d.status.replace(/_/g, " "), d.region ?? ""])}
    />
  );
}

/** The Email page: how the site sends, how sending went, and a check email to try it. */
export function EmailPanel() {
  const [days, setDays] = useRememberedRange<string>("email", "30");
  const [view, setView] = useState("all");
  const { data, error, reload } = useAdminData<EmailPayload>(`/api/admin/email?days=${days}`);
  const action = useAction(reload);

  const chart = useMemo(() => {
    const byDay = data?.byDay ?? [];
    const label = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
    return {
      labels: byDay.map((d) => label(d.day)),
      series: [
        { id: "all", label: "Emails", color: "var(--color-series-1)", values: byDay.map((d) => d.all) },
        { id: "problems", label: "Bounced or not sent", color: "var(--color-series-2)", values: byDay.map((d) => d.problems) },
      ],
    };
  }, [data]);

  const share = data ? deliveredShare(data.totals) : null;
  const list = data ? (view === "problems" ? data.problems : data.recent) : [];

  return (
    <AdminPanel title="Email" ready={!!data} error={error} reload={reload} control={<Segmented value={days} onChange={setDays} options={WINDOWS} />}>
      {data ? (
        <>
          <SetupLine setup={data.setup} />
          {!data.migrated ? (
            <p role="note" className="text-[13px] text-[color:var(--color-ink)]">
              The email log turns on once migration 20261203100000_email_auth has run.
            </p>
          ) : null}

          <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Kpi label="Emails" value={whole(data.totals.all)} />
            <Kpi label="Delivered" value={whole(data.totals.delivered)} />
            <Kpi label="On the way" value={whole(data.totals.onTheWay)} />
            <Kpi label="Bounced" value={whole(data.totals.bounced)} />
            <Kpi label="Not sent" value={whole(data.totals.failed)} />
            <Kpi label="Delivered share" value={share === null ? "None yet" : `${share}%`} />
          </section>

          {data.byDay.length > 0 ? (
            <Section title="Emails by day">
              <MultiLineChart labels={chart.labels} series={chart.series} type="bar" switchable={false} height={220} legend />
            </Section>
          ) : null}

          <Section title="By kind">
            <Table
              head={["Kind", "Emails", "Delivered", "Bounced or not sent"]}
              empty="No email sent in this window."
              rows={data.byKind.map((k) => [k.label, whole(k.all), whole(k.delivered), whole(k.problems)])}
            />
          </Section>

          <Section title="Messages" control={<Segmented value={view} onChange={setView} options={LIST_VIEWS} />}>
            <Table
              head={["To", "Kind", "Status", "Why", "When"]}
              empty={view === "problems" ? "Nothing bounced or failed in this window." : "No email sent in this window."}
              rows={messageRows(list)}
            />
          </Section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Sending domains">
              <Domains domains={data.domains} />
            </Card>
            <Card title="Send a check email">
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  action.run(() => sendCheckEmail(form));
                }}
              >
                <p className={muted}>Sends a short email to the address you type, so you can see sending work from start to end.</p>
                <div>
                  <Label htmlFor="check-to">Your email</Label>
                  <input id="check-to" name="to" type="email" autoComplete="email" required maxLength={254} className={fieldClass} style={fieldStyle} />
                </div>
                <Button strong disabled={action.pending || data.setup.mode === "off"}>
                  {action.pending ? "Sending" : "Send"}
                </Button>
                <Status text={action.message} />
              </form>
            </Card>
          </div>
        </>
      ) : null}
    </AdminPanel>
  );
}
