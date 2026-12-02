"use client";

import { useMemo, useState } from "react";

import {
  blockAddress,
  endLift,
  liftLimit,
  unblockAddress,
} from "@/app/(app)/admin/security/actions";
import {
  BLOCK_FOR,
  kindLabel,
  LIFT_FOR,
  SUSPICIOUS,
  type SecurityBlockView,
} from "@/lib/admin/security-view";
import type { SecurityPayload } from "@/lib/admin/types";
import { ago, whole } from "@/lib/dashboard/format";
import { MultiLineChart } from "@/stats/charts/multi-line-chart";
import { Kpi, Section, Segmented, Table } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import {
  Button,
  Card,
  fieldClass,
  fieldStyle,
  Label,
  Status,
} from "../controls";
import { RlsWarning } from "../database/database-panel";
import { useAction } from "../use-action";
import { useAdminData } from "../use-admin-data";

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
      className="rounded-md border px-2 py-0.5 text-[11.5px] font-medium transition-colors hover:bg-[color:var(--color-canvas-soft)] disabled:cursor-not-allowed disabled:opacity-60"
      style={{ borderColor: "var(--color-border)", color: "var(--color-ink)" }}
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

/** The Security console: what the log says, who looks suspicious, and the blocks and lifts the operator controls. */
export function SecurityPanel() {
  const [days, setDays] = useState("30");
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
        {
          id: "signIns",
          label: "Sign ins",
          color: "var(--color-chart)",
          values: daily.map((d) => d.signIns),
        },
        {
          id: "failures",
          label: "Failed sign ins",
          color: "var(--color-chart-deep)",
          values: daily.map((d) => d.failures),
        },
        {
          id: "admin",
          label: "Failed admin sign ins",
          color: "var(--color-chart-soft)",
          values: daily.map((d) => d.adminFailures),
        },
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
              Blocks, lifts and addresses turn on once migration
              20261203000000_security_core has run. Until then this page shows
              the counts alone.
            </p>
          ) : null}

          <section className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            {TILES.map(([kind, label]) => (
              <Kpi
                key={kind}
                label={label}
                value={whole(data.counts[kind] ?? 0)}
              />
            ))}
          </section>

          <Status text={action.message} />

          {data.migrated ? (
            <>
              <Section
                title={`Blocked addresses (${whole(liveBlocks.length)} live)`}
              >
                <div className="space-y-4">
                  <div className="whitespace-nowrap">
                    <Table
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
                  <Card title="Block an address">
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
                        <select
                          id="block-for"
                          name="for"
                          defaultValue="1440"
                          className={fieldClass}
                          style={fieldStyle}
                        >
                          {BLOCK_FOR.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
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
                      A block reaches every server within about 30 seconds. It
                      cannot cover your own address
                      {data.you ? ` (${data.you})` : ""}.
                    </p>
                  </Card>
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
                    head={[
                      "Address",
                      "Suspicious",
                      "All",
                      "Most common",
                      "Accounts",
                      "Country",
                      "Last seen",
                      "",
                    ]}
                    empty={
                      ipView === "all"
                        ? "No event with an address yet."
                        : "Nothing suspicious has been logged with an address."
                    }
                    rows={ips.map((ip) => [
                      <span key="a" className="font-mono text-[12px]">
                        {ip.ip}
                        {ip.ip === data.you ? (
                          <span className={`ml-1.5 ${muted}`}>you</span>
                        ) : null}
                      </span>,
                      whole(ip.suspicious),
                      whole(ip.hits),
                      <span key="k" className="whitespace-nowrap">
                        {ip.top.join(", ")}
                      </span>,
                      whole(ip.accounts),
                      ip.country ?? "",
                      ago(ip.lastAt),
                      ip.blocked ? (
                        <span key="b" className={muted}>
                          Blocked
                        </span>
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
                    head={[
                      "When",
                      "What",
                      "Address",
                      "Account",
                      "Route",
                      "Detail",
                    ]}
                    empty={
                      eventView === "all"
                        ? "No security events yet."
                        : "No suspicious events in the newest 200."
                    }
                    rows={events.map((e) => [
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
                          className="whitespace-nowrap font-mono text-[12px] underline decoration-dotted underline-offset-2"
                          onClick={() => setBlockTarget(e.ip ?? "")}
                          title="Put this address in the block form"
                        >
                          {e.ip}
                        </button>
                      ) : (
                        ""
                      ),
                      e.account ?? "",
                      e.route ? (
                        <span key="r" className="font-mono text-[12px]">
                          {e.route}
                        </span>
                      ) : (
                        ""
                      ),
                      e.reason ? e.reason.charAt(0).toUpperCase() + e.reason.slice(1) : "",
                    ])}
                  />
                </div>
              </Section>

              <Section title="Lifts">
                <div className="space-y-4">
                  <p className={muted}>
                    A lift lets one device or address past the sign up limits
                    (one account per device, and sign ups per address a day) for
                    a while, and starts its other limits again from zero. Use it
                    for a shared computer or a school network.
                  </p>
                  <div className="whitespace-nowrap">
                    <Table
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
                  <Card title="Lift a device or address">
                    <form
                      className="grid gap-3 md:grid-cols-[minmax(0,0.6fr)_minmax(0,1.3fr)_minmax(0,0.6fr)_minmax(0,1.2fr)_auto] md:items-end"
                      action={(form) => action.run(() => liftLimit(form))}
                    >
                      <div>
                        <Label htmlFor="lift-kind">What</Label>
                        <select
                          id="lift-kind"
                          name="kind"
                          defaultValue="ip"
                          className={fieldClass}
                          style={fieldStyle}
                        >
                          <option value="ip">Address</option>
                          <option value="device">Device</option>
                        </select>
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
                        <select
                          id="lift-for"
                          name="for"
                          defaultValue="168"
                          className={fieldClass}
                          style={fieldStyle}
                        >
                          {LIFT_FOR.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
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
                  </Card>
                </div>
              </Section>

              {pastBlocks.length ? (
                <Section title="Blocks that ended, last 30 days">
                  <div className="whitespace-nowrap">
                    <Table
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

          <Section title={`Sign ins and failures, last ${data.days} days`}>
            <MultiLineChart
              labels={chart.labels}
              series={chart.series}
              type="bar"
              switchable={false}
              height={240}
              legend
            />
          </Section>
          <Section title="Your recent memory views">
            <Table
              head={["Whose memory", "When"]}
              empty="You have not opened anyone's memory."
              rows={data.memoryViews.map((v) => [v.label, ago(v.at)])}
            />
          </Section>
          <p className={muted}>
            Every table has Row Level Security{" "}
            {data.rlsOff.length ? "except the ones named above" : "on"}.
            Addresses are kept 30 days, then only as keyed hashes. Clearing
            cookies or changing networks can get around the sign up limits; they
            raise the cost, they cannot make it impossible.
          </p>
        </>
      ) : null}
    </AdminPanel>
  );
}
