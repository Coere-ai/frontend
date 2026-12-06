"use client";

import { useMemo, useState } from "react";

import {
  blockAddress,
  endLift,
  liftDevice,
  liftLimit,
  unblockAddress,
} from "@/app/(app)/admin/security/actions";
import { Select } from "@/components/ui/select";
import {
  BLOCK_FOR,
  kindLabel,
  LIFT_FOR,
  refusedDevice,
  SUSPICIOUS,
  type SecurityBlockView,
} from "@/lib/admin/security-view";
import type { SecurityPayload } from "@/lib/admin/types";
import { ago, whole } from "@/lib/dashboard/format";
import { MultiLineChart } from "@/stats/charts/multi-line-chart";
import { Disclosure, StatusDot, useShowMore } from "@/stats/panel/parts";
import { Framed, Kpi, Section, Segmented, StatList, Table } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import {
  Button,
  fieldClass,
  fieldStyle,
  Label,
  Status,
} from "../controls";
import { RlsWarning } from "../database/database-panel";
import { useAction } from "../use-action";
import { useAdminData } from "../use-admin-data";
import { useRememberedRange } from "../metrics/range-memory";

/** What a lift is for, as the form offers it. */
const LIFT_KINDS = [
  { value: "ip", label: "Address" },
  { value: "device", label: "Device" },
];

/** The headline counts in view; the rest of TILES waits under More figures. */
const LEAD = new Set(["sign_in", "sign_in_failed", "scanner_probe", "blocked_request"]);

/** The headline counts, each naming its security_events kind. */
const TILES: Array<[kind: string, label: string]> = [
  ["sign_in", "Sign ins"],
  ["sign_in_failed", "Failed sign ins"],
  ["rate_limited", "Rate limit hits"],
  ["scanner_probe", "Scanner probes"],
  ["suspicious_request", "Suspicious requests"],
  ["blocked_request", "Blocked requests"],
  ["ip_blocked", "Addresses blocked"],
  ["token_rejected", "Refused tokens"],
  ["device_revoked", "Revoked devices"],
  ["connect_refused", "Connect refusals"],
  ["usage_limited", "Spend limit hits"],
  ["account_deleted", "Deleted accounts"],
  ["admin_sign_in_failed", "Failed admin sign ins"],
  ["admin_viewed_memory", "Admin memory views"],
  ["cloud_rate_limited", "Cloud rate limit hits"],
  ["cloud_bulk_read", "Bulk chat reads"],
  ["frame_session", "New frame session addresses"],
  ["rules_refused", "Rules refused"],
];

const WINDOWS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
];

const IP_VIEWS = [
  { value: "suspicious", label: "Suspicious" },
  { value: "all", label: "All addresses" },
];

const EVENT_VIEWS = [
  { value: "suspicious", label: "Suspicious" },
  { value: "all", label: "All" },
];

const muted = "text-[12px] text-[color:var(--color-muted)]";

/** A plain text button for an action inside a table row. */
function RowAction({
  onClick,
  disabled,
  children,
  label,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="h-7 rounded-md border px-2.5 text-[12px] transition-colors hover:bg-[color:var(--color-raised)] disabled:cursor-not-allowed disabled:opacity-60"
      style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)", color: "var(--color-ink)" }}
    >
      {children}
    </button>
  );
}

function until(b: SecurityBlockView): string {
  if (b.liftedAt) return `Lifted ${ago(b.liftedAt)}`;
  if (!b.expiresAt) return "Until lifted";
  const left = Date.parse(b.expiresAt) - Date.now();
  if (left <= 0) return `Ended ${ago(b.expiresAt)}`;
  const minutes = Math.ceil(left / 60_000);
  if (minutes < 120) return `${minutes} min left`;
  const hours = Math.round(minutes / 60);
  return hours < 48
    ? `${hours} hours left`
    : `${Math.round(hours / 24)} days left`;
}

/**
 * An event's detail. A refused sign up that names its browser gets a Lift,
 * which clears that browser's count of accounts and lets it sign up again.
 */
function DetailCell({ kind, reason, route, pending, onLift }: { kind: string; reason: string | null; route: string | null; pending: boolean; onLift: (id: string) => void }) {
  const device = refusedDevice(kind, reason);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="text-[color:var(--color-muted)]" title={route ?? undefined}>
        {reason ? reason.charAt(0).toUpperCase() + reason.slice(1) : (route ?? "")}
      </span>
      {device ? (
        <RowAction onClick={() => onLift(device)} disabled={pending} label={`Lift the browser ${device.slice(0, 8)}: clears its accounts count so it may sign up again`}>
          Lift
        </RowAction>
      ) : null}
    </span>
  );
}

/** The Security console: what the log says, who looks suspicious, and the blocks and lifts the operator controls. */
export function SecurityPanel() {
  const [days, setDays] = useRememberedRange<string>("security", "30");
  const [eventView, setEventView] = useState("suspicious");
  const [ipView, setIpView] = useState("suspicious");
  const { data, error, reload } = useAdminData<SecurityPayload>(
    `/api/admin/security?days=${days}`,
  );
  const action = useAction(reload);
  const [blockTarget, setBlockTarget] = useState("");

  const chart = useMemo(() => {
    const daily = data?.daily ?? [];
    const label = (d: string) =>
      `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
    return {
      labels: daily.map((d) => label(d.date)),
      series: [
        { id: "signIns", label: "Sign ins", color: "var(--color-series-1)", values: daily.map((d) => d.signIns) },
        { id: "failures", label: "Failed sign ins", color: "var(--color-series-2)", values: daily.map((d) => d.failures) },
        { id: "admin", label: "Failed admin sign ins", color: "var(--color-series-3)", values: daily.map((d) => d.adminFailures) },
      ],
    };
  }, [data]);

  const events = useMemo(
    () =>
      (data?.recent ?? []).filter(
        (e) =>
          eventView === "all" ||
          SUSPICIOUS.has(e.kind) ||
          e.kind === "ip_blocked",
      ),
    [data, eventView],
  );
  const ips = useMemo(
    () =>
      (data?.ips ?? []).filter((ip) => ipView === "all" || ip.suspicious > 0),
    [data, ipView],
  );
  const recent = useShowMore(events, 15);
  const liveBlocks = (data?.blocks ?? []).filter((b) => b.live);
  const pastBlocks = (data?.blocks ?? []).filter((b) => !b.live);

  return (
    <AdminPanel
      title="Security"
      ready={!!data}
      error={error}
      reload={reload}
      control={<Segmented value={days} onChange={setDays} options={WINDOWS} />}
    >
      {data ? (
        <>
          <RlsWarning names={data.rlsOff.map((t) => `${t.schema}.${t.name}`)} />
          {!data.migrated ? (
            <p
              role="note"
              className="text-[13px] text-[color:var(--color-ink)]"
            >
              Run migration 20261203000000_security_core for blocks, lifts and
              addresses.
            </p>
          ) : null}

          <section aria-label="Counts" className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {TILES.filter(([kind]) => LEAD.has(kind)).map(([kind, label]) => (
                <Kpi key={kind} label={label} value={whole(data.counts[kind] ?? 0)} />
              ))}
            </div>
            <Disclosure summary="More figures">
              <StatList items={TILES.filter(([kind]) => !LEAD.has(kind)).map(([kind, label]) => ({ label, value: whole(data.counts[kind] ?? 0) }))} />
            </Disclosure>
          </section>

          <Section title={`Sign ins and failures, last ${data.days} days`}>
            <Framed>
              <MultiLineChart labels={chart.labels} series={chart.series} type="bar" switchable={false} height={220} legend />
            </Framed>
          </Section>

          <Status text={action.message} />

          {data.migrated ? (
            <>
              <Section
                title={`Blocked addresses (${whole(liveBlocks.length)} live)`}
              >
                <div className="space-y-4">
                  <div className="whitespace-nowrap">
                    <Table
                      left={3}
                      head={[
                        "Address or range",
                        "Why",
                        "By",
                        "Since",
                        "Ends",
                        "",
                      ]}
                      empty="No address is blocked."
                      rows={liveBlocks.map((b) => [
                        <span key="t" className="font-mono text-[12px]">
                          {b.target}
                        </span>,
                        b.reason || "No reason given",
                        b.source === "auto" ? "Automatic" : "You",
                        ago(b.createdAt),
                        until(b),
                        <RowAction
                          key="u"
                          label={`Unblock ${b.target}`}
                          disabled={action.pending}
                          onClick={() => action.run(() => unblockAddress(b.id))}
                        >
                          Unblock
                        </RowAction>,
                      ])}
                    />
                  </div>
                  <Disclosure summary="Block an address" id="section-block-an-address">
                    <form
                      className="grid gap-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,1.4fr)_auto] md:items-end"
                      action={(form) => action.run(() => blockAddress(form))}
                    >
                      <div>
                        <Label htmlFor="block-target">Address or range</Label>
                        <input
                          id="block-target"
                          name="target"
                          required
                          value={blockTarget}
                          onChange={(e) => setBlockTarget(e.target.value)}
                          placeholder="203.0.113.7 or 203.0.113.0/24"
                          className={`${fieldClass} font-mono`}
                          style={fieldStyle}
                          autoComplete="off"
                          spellCheck={false}
                        />
                      </div>
                      <div>
                        <Label htmlFor="block-for">For</Label>
                        <Select tone="panel" id="block-for" name="for" defaultValue="1440" options={BLOCK_FOR} />
                      </div>
                      <div>
                        <Label htmlFor="block-reason">Reason</Label>
                        <input
                          id="block-reason"
                          name="reason"
                          maxLength={200}
                          placeholder="What you saw"
                          className={fieldClass}
                          style={fieldStyle}
                          autoComplete="off"
                        />
                      </div>
                      <Button strong disabled={action.pending}>
                        Block
                      </Button>
                    </form>
                    <p className={`mt-2 ${muted}`}>
                      Live within 30 seconds.{data.you ? ` You are ${data.you}.` : ""}
                    </p>
                  </Disclosure>
                </div>
              </Section>

              <Section
                title="Addresses, last 30 days"
                control={
                  <Segmented
                    value={ipView}
                    onChange={setIpView}
                    options={IP_VIEWS}
                  />
                }
              >
                <div className="whitespace-nowrap">
                  <Table
                    left={3}
                    head={["Address", "Most common", "Country", "Suspicious", "Last seen", ""]}
                    empty={
                      ipView === "all"
                        ? "No event with an address yet."
                        : "Nothing suspicious has been logged with an address."
                    }
                    rows={ips.map((ip) => [
                      <span key="a" className="font-mono text-[12px]" title={`${whole(ip.hits)} events in all, ${whole(ip.accounts)} ${ip.accounts === 1 ? "account" : "accounts"}`}>
                        {ip.ip}
                        {ip.ip === data.you ? (
                          <span className={`ml-1.5 ${muted}`}>you</span>
                        ) : null}
                      </span>,
                      <span key="k" className="block max-w-[22rem] truncate text-[color:var(--color-muted)]" title={ip.top.join(", ")}>
                        {ip.top.join(", ")}
                      </span>,
                      ip.country ?? "",
                      whole(ip.suspicious),
                      ago(ip.lastAt),
                      ip.blocked ? (
                        <StatusDot key="b" tone="negative">
                          Blocked
                        </StatusDot>
                      ) : ip.ip === data.you ? null : (
                        <RowAction
                          key="b"
                          label={`Block ${ip.ip} for a day`}
                          disabled={action.pending}
                          onClick={() => {
                            const form = new FormData();
                            form.set("target", ip.ip);
                            form.set("for", "1440");
                            form.set(
                              "reason",
                              ip.top[0]
                                ? `From the suspicious list: ${ip.top[0]}`
                                : "From the suspicious list",
                            );
                            action.run(() => blockAddress(form));
                          }}
                        >
                          Block a day
                        </RowAction>
                      ),
                    ])}
                  />
                </div>
              </Section>

              <Section
                title="Recent events"
                control={
                  <Segmented
                    value={eventView}
                    onChange={setEventView}
                    options={EVENT_VIEWS}
                  />
                }
              >
                <div>
                  <Table
                    left={5}
                    head={["When", "What", "Address", "Account", "Detail"]}
                    empty={
                      eventView === "all"
                        ? "No security events yet."
                        : "No suspicious events in the newest 200."
                    }
                    rows={recent.shown.map((e) => [
                      <span key="w" className="whitespace-nowrap">
                        {ago(e.at)}
                      </span>,
                      <span key="k" className="whitespace-nowrap">
                        {kindLabel(e.kind)}
                        {e.hits > 1 ? (
                          <span className={`ml-1 ${muted}`}>
                            x{whole(e.hits)}
                          </span>
                        ) : null}
                      </span>,
                      e.ip ? (
                        <button
                          key="a"
                          type="button"
                          className="whitespace-nowrap font-mono text-[12px] hover:underline"
                          onClick={() => setBlockTarget(e.ip ?? "")}
                          title="Put this address in the block form"
                        >
                          {e.ip}
                        </button>
                      ) : (
                        ""
                      ),
                      e.account ?? "",
                      <DetailCell key="d" kind={e.kind} reason={e.reason} route={e.route} pending={action.pending} onLift={(id) => action.run(() => liftDevice(id))} />,
                    ])}
                  />
                  {recent.more}
                </div>
              </Section>

              <Section title="Lifts">
                <div className="space-y-4">
                  <p className={muted}>Lifting a device clears its count of accounts, so that browser may sign up again. Lift on a refused sign up does it in one click.</p>
                  <div className="whitespace-nowrap">
                    <Table
                      left={3}
                      head={[
                        "What",
                        "Device or address",
                        "Why",
                        "Since",
                        "Ends",
                        "",
                      ]}
                      empty="Nothing is lifted."
                      rows={data.lifts.map((l) => [
                        l.kind === "ip" ? "Address" : "Device",
                        <span key="l" className="font-mono text-[12px]">
                          {l.label}
                        </span>,
                        l.reason || "No reason given",
                        ago(l.createdAt),
                        new Date(l.expiresAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                        }),
                        <RowAction
                          key="e"
                          label={`End the lift of ${l.label}`}
                          disabled={action.pending}
                          onClick={() => action.run(() => endLift(l.id))}
                        >
                          End
                        </RowAction>,
                      ])}
                    />
                  </div>
                  <Disclosure summary="Lift a device or address" id="section-lift-a-device-or-address">
                    <form
                      className="grid gap-3 md:grid-cols-[minmax(0,0.6fr)_minmax(0,1.3fr)_minmax(0,0.6fr)_minmax(0,1.2fr)_auto] md:items-end"
                      action={(form) => action.run(() => liftLimit(form))}
                    >
                      <div>
                        <Label htmlFor="lift-kind">What</Label>
                        <Select tone="panel" id="lift-kind" name="kind" defaultValue="ip" options={LIFT_KINDS} />
                      </div>
                      <div>
                        <Label htmlFor="lift-value">Address or device id</Label>
                        <input
                          id="lift-value"
                          name="value"
                          required
                          placeholder="203.0.113.7"
                          className={`${fieldClass} font-mono`}
                          style={fieldStyle}
                          autoComplete="off"
                          spellCheck={false}
                        />
                      </div>
                      <div>
                        <Label htmlFor="lift-for">For</Label>
                        <Select tone="panel" id="lift-for" name="for" defaultValue="168" options={LIFT_FOR} />
                      </div>
                      <div>
                        <Label htmlFor="lift-reason">Reason</Label>
                        <input
                          id="lift-reason"
                          name="reason"
                          maxLength={200}
                          placeholder="Who asked, and why"
                          className={fieldClass}
                          style={fieldStyle}
                          autoComplete="off"
                        />
                      </div>
                      <Button strong disabled={action.pending}>
                        Lift
                      </Button>
                    </form>
                  </Disclosure>
                </div>
              </Section>

              {pastBlocks.length ? (
                <Section title="Blocks that ended, last 30 days">
                  <div className="whitespace-nowrap">
                    <Table
                      left={3}
                      head={["Address or range", "Why", "By", "Since", "Ended"]}
                      empty=""
                      rows={pastBlocks.map((b) => [
                        <span key="t" className="font-mono text-[12px]">
                          {b.target}
                        </span>,
                        b.reason || "No reason given",
                        b.source === "auto" ? "Automatic" : "You",
                        ago(b.createdAt),
                        until(b),
                      ])}
                    />
                  </div>
                </Section>
              ) : null}
            </>
          ) : null}

          <Section title="Your recent memory views">
            <Table
              head={["Whose memory", "When"]}
              empty="You have not opened anyone's memory."
              rows={data.memoryViews.map((v) => [v.label, ago(v.at)])}
            />
          </Section>
          <p className={muted}>
            {data.rlsOff.length ? (
              <StatusDot tone="negative">Row Level Security is off on the tables named above</StatusDot>
            ) : (
              <StatusDot tone="positive">Row Level Security is on for every table</StatusDot>
            )}
          </p>
        </>
      ) : null}
    </AdminPanel>
  );
}
