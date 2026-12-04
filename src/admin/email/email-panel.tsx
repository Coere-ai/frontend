"use client";

import { useEffect, useState } from "react";

import { sendCheckEmail } from "@/app/(app)/admin/email/actions";
import { savePostalAddress } from "@/app/(app)/admin/email/campaign-actions";
import type { EmailPayload } from "@/lib/admin/email";
import type { StudioPayload } from "@/lib/email/campaign/studio";
import { Disclosure, StatusDot } from "@/stats/panel/parts";
import { Segmented, Table } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { Button, Card, fieldClass, fieldStyle, Label, Status } from "../controls";
import { useAction } from "../use-action";
import { useAdminData } from "../use-admin-data";

import { OutboundTab } from "./outbound-tab";
import { SendTab } from "./send-tab";
import { TemplatesTab } from "./templates-tab";

/**
 * The Email page (docs/admin.md, Emails), in four tabs:
 *
 * - Outbound: every email the site sent, codes and campaigns, with each
 *   status and its time, and each campaign's totals.
 * - Templates: the HTML editor with its live preview, the image bank, the
 *   variables and the prompt for your own AI.
 * - Send: a template to an audience, with the confirmation and the progress.
 * - Setup: how the site sends, the sending domains, the postal address and a
 *   check email.
 *
 * The tab is kept in the address (?tab=), so a link opens the right one.
 */

const WINDOWS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
];

const TABS = [
  { id: "outbound", label: "Outbound" },
  { id: "templates", label: "Templates" },
  { id: "send", label: "Send" },
  { id: "setup", label: "Setup" },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** The anchors of the Setup tab, so a link to one (from Spotlight or the assistant) opens it. */
const SETUP_ANCHORS = ["section-sending-domains", "section-send-a-check-email", "section-postal-address", "section-resend-settings"];

const muted = "text-[12px] text-[color:var(--color-muted)]";

function tabFromLocation(): Tab {
  if (typeof window === "undefined") return "outbound";
  const t = new URLSearchParams(window.location.search).get("tab");
  if (TABS.some((x) => x.id === t)) return t as Tab;
  const hash = window.location.hash.slice(1);
  const named = TABS.find((x) => hash === `email-tab-${x.id}`);
  if (named) return named.id;
  if (hash === "email-template-tools") return "templates";
  return SETUP_ANCHORS.includes(hash) ? "setup" : "outbound";
}

/** How the site sends email, as one status line. */
function SetupLine({ setup }: { setup: EmailPayload["setup"] }) {
  const line = "text-[13px] text-[color:var(--color-ink)]";
  if (setup.mode === "resend") {
    return (
      <p className={line}>
        <StatusDot tone={setup.webhook ? "positive" : "warning"}>
          {setup.webhook ? `Sending through Resend from ${setup.from}` : `Sending through Resend from ${setup.from}. Set RESEND_WEBHOOK_SECRET to see deliveries here.`}
        </StatusDot>
      </p>
    );
  }
  if (setup.mode === "sink") {
    return (
      <p className={line}>
        <StatusDot tone="warning">Local run: emails stay in a local folder</StatusDot>
      </p>
    );
  }
  return (
    <p role="note" className={line}>
      <StatusDot tone="negative">{`Email is not set up. Set ${setup.missing.join(" and ")} and deploy again. Until then sign up is closed.`}</StatusDot>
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

function PostalAddress({ studio, reload }: { studio: StudioPayload | null; reload: () => void }) {
  const action = useAction(reload);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const text = String(new FormData(e.currentTarget).get("postal") ?? "");
        action.run(() => savePostalAddress(text));
      }}
    >
      <div>
        <Label htmlFor="postal">Postal address, on one line</Label>
        <input id="postal" name="postal" key={studio?.postalAddress ?? ""} defaultValue={studio?.postalAddress ?? ""} maxLength={300} className={fieldClass} style={fieldStyle} />
      </div>
      <Button strong disabled={action.pending || !studio}>
        {action.pending ? "Saving" : "Save"}
      </Button>
      <Status text={action.message} />
    </form>
  );
}

function ResendSettings() {
  const item = "text-[13px] leading-relaxed text-[color:var(--color-ink)]";
  return (
    <ol className="list-decimal space-y-2 pl-5">
      <li className={item}>In Resend, Domains, the sending domain, Configuration: turn on Open tracking and Click tracking.</li>
      <li className={item}>
        In Webhooks, the endpoint https://www.coere.ai/api/email/resend: add the events email.opened and email.clicked beside the delivery events.
      </li>
      <li className={item}>Opens are approximate. Apple Mail opens every image for privacy, which counts as an open, and apps that block images count none.</li>
    </ol>
  );
}

/** The Email page. */
export function EmailPanel() {
  const [tab, setTab] = useState<Tab>("outbound");
  const [days, setDays] = useState("30");
  const [sendTemplate, setSendTemplate] = useState<string | null>(null);
  const { data, error, reload } = useAdminData<EmailPayload>(`/api/admin/email?days=${days}`);
  const studio = useAdminData<StudioPayload>("/api/admin/email/studio", { poll: false });
  const action = useAction(reload);

  // The address picks the tab when the page opens, and again when Spotlight or the assistant jumps to an anchor on another tab.
  useEffect(() => {
    const follow = () => {
      const t = tabFromLocation();
      if (t !== "outbound" || !window.location.hash) setTab(t);
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  const pick = (t: Tab) => {
    setTab(t);
    const url = new URL(window.location.href);
    if (t === "outbound") url.searchParams.delete("tab");
    else url.searchParams.set("tab", t);
    url.hash = "";
    window.history.replaceState(null, "", url);
  };

  return (
    <AdminPanel
      title="Email"
      ready={!!data}
      error={error}
      reload={() => {
        reload();
        studio.reload();
      }}
      control={tab === "outbound" ? <Segmented value={days} onChange={setDays} options={WINDOWS} /> : undefined}
    >
      <div role="tablist" aria-label="Email" className="-mt-2 flex gap-1 overflow-x-auto border-b" style={{ borderColor: "var(--color-border)" }}>
        {TABS.map((t) => {
          const on = t.id === tab;
          return (
            <button
              key={t.id}
              id={`email-tab-${t.id}`}
              role="tab"
              type="button"
              aria-selected={on}
              aria-controls={`email-panel-${t.id}`}
              onClick={() => pick(t.id)}
              className={`-mb-px shrink-0 border-b-2 px-3 py-2.5 text-[14px] transition-colors ${on ? "text-[color:var(--color-ink)]" : "border-transparent text-[color:var(--color-muted)] hover:text-[color:var(--color-ink)]"}`}
              style={on ? { borderColor: "var(--color-accent)" } : undefined}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {data ? (
        <div id={`email-panel-${tab}`} role="tabpanel" aria-labelledby={`email-tab-${tab}`} className="space-y-6">
          {!data.migrated ? (
            <p role="note" className="text-[13px] text-[color:var(--color-ink)]">
              The email log turns on once migration 20261203100000_email_auth has run.
            </p>
          ) : null}

          {tab === "outbound" ? <OutboundTab data={data} days={days} /> : null}
          {tab === "templates" ? (
            <TemplatesTab
              studio={studio.data}
              onSendTemplate={(id) => {
                setSendTemplate(id);
                pick("send");
              }}
            />
          ) : null}
          {tab === "send" ? <SendTab studio={studio.data} templateId={sendTemplate} onSetup={() => pick("setup")} /> : null}
          {tab === "setup" ? (
            <div className="space-y-6">
              <SetupLine setup={data.setup} />
              <div className="grid items-start gap-4 lg:grid-cols-2">
                <Card title="Postal address" def="Every campaign email ends with it, as the US CAN-SPAM Act and similar laws ask. A street address, a PO box or a registered mailbox all count.">
                  <PostalAddress studio={studio.data} reload={studio.reload} />
                </Card>
                <Card title="Sending domains">
                  <Domains domains={data.domains} />
                </Card>
                <Card title="Send a check email" def="Sends a short email to the address you type, so you can see sending work from start to end.">
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = new FormData(e.currentTarget);
                      action.run(() => sendCheckEmail(form));
                    }}
                  >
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
              <Disclosure summary="Resend settings" id="section-resend-settings">
                <ResendSettings />
              </Disclosure>
            </div>
          ) : null}
        </div>
      ) : null}
    </AdminPanel>
  );
}
