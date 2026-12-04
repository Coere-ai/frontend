"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { approveAccess, declineAccess } from "@/app/(app)/admin/access/actions";
import type { AccessPayload } from "@/lib/admin/requests";
import { ACCESS_STATUS_LABEL, DECIDED_BY_LABEL, inviteWord, searchRows, type AccessRow, type AccessStatus } from "@/lib/admin/requests-rows";
import { ago, day } from "@/lib/dashboard/format";
import { Section, Segmented, Table } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { Button, Card, fieldClass, fieldStyle, Label, Status } from "../controls";
import { useAction } from "../use-action";
import { useAdminData } from "../use-admin-data";
import { CopyButton, Facts, NeedsMigration, quiet, SearchBox, Written } from "./parts";

type Filter = AccessStatus | "all";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "declined", label: "Declined" },
  { value: "all", label: "All" },
];

const MAX_AT_ONCE = 25;

/** Blank is free for good; otherwise 1 to 36 months. */
function readMonths(raw: string): number | null | "bad" {
  const s = raw.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n >= 1 && n <= 36 ? n : "bad";
}

/**
 * /admin/access: who asked for access, and the decision. Approve makes a
 * personal Coere Premium invite for each (Custom lists it) and emails the
 * link; Approve again sends the same link while it works, or a new one.
 * Decline sends nothing unless the box is ticked.
 */
export function AccessPanel() {
  const { data, error, reload } = useAdminData<AccessPayload>("/api/admin/access");
  const action = useAction(reload);
  const [filter, setFilter] = useState<Filter>("pending");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [openId, setOpenId] = useState<number | null>(null);
  const [months, setMonths] = useState("");
  const [declineEmail, setDeclineEmail] = useState(false);
  // When the page opened, for whether an invite still works; the minute poll keeps the rest fresh.
  const [now] = useState(Date.now);

  const rows = useMemo(() => {
    const all = data?.rows ?? [];
    const byStatus = filter === "all" ? all : all.filter((r) => r.status === filter);
    return searchRows(byStatus, query, (r) => `${r.name} ${r.email} ${r.company ?? ""} ${r.useCase ?? ""}`);
  }, [data, filter, query]);
  const opened = data?.rows.find((r) => r.id === openId) ?? null;
  const chosen = rows.filter((r) => picked.has(r.id));
  const counts = data?.counts ?? {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  const toggle = (id: number) =>
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  function approve(list: AccessRow[]) {
    const m = readMonths(months);
    if (m === "bad") return window.alert("Give 1 to 36 months, or leave it blank for free for good.");
    if (!list.length || list.length > MAX_AT_ONCE) return window.alert(`Pick 1 to ${MAX_AT_ONCE} requests.`);
    const names = list.map((r) => r.name).join(", ");
    const plan = m ? `Coere Premium free for ${m} ${m === 1 ? "month" : "months"}` : "Coere Premium free for good";
    if (!window.confirm(`Approve ${names}? Each gets a personal invite (${plan}, the link works 30 days for one account) by email.`)) return;
    action.run(async () => {
      const r = await approveAccess(
        list.map((x) => x.id),
        { months: m, via: "panel" },
      );
      if (r.ok) setPicked(new Set());
      return r;
    });
  }

  function decline(list: AccessRow[]) {
    if (!list.length || list.length > MAX_AT_ONCE) return window.alert(`Pick 1 to ${MAX_AT_ONCE} requests.`);
    const names = list.map((r) => r.name).join(", ");
    if (!window.confirm(`Decline ${names}? ${declineEmail ? "Each gets a short email saying so." : "Nothing is sent."}`)) return;
    action.run(async () => {
      const r = await declineAccess(
        list.map((x) => x.id),
        { email: declineEmail, via: "panel" },
      );
      if (r.ok) setPicked(new Set());
      return r;
    });
  }

  const allShownPicked = rows.length > 0 && rows.every((r) => picked.has(r.id));

  return (
    <AdminPanel title="Access" ready={!!data} error={error} reload={reload}>
      {data?.needsMigration ? <NeedsMigration /> : null}
      {opened ? <Opened row={opened} now={now} pending={action.pending} onApprove={() => approve([opened])} onDecline={() => decline([opened])} onClose={() => setOpenId(null)} /> : null}

      <Card title="Decide" id="section-decide">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-40">
            <Label htmlFor="access-months">Free for, in months</Label>
            <input id="access-months" inputMode="numeric" placeholder="For good" value={months} onChange={(e) => setMonths(e.target.value)} className={fieldClass} style={fieldStyle} />
          </div>
          <Button strong type="button" disabled={action.pending || chosen.length === 0} onClick={() => approve(chosen)}>
            Approve {chosen.length ? chosen.length : ""}
          </Button>
          <Button type="button" disabled={action.pending || chosen.length === 0} onClick={() => decline(chosen)}>
            Decline {chosen.length ? chosen.length : ""}
          </Button>
          <label className="flex items-center gap-2 pb-1.5 text-[12px] text-[color:var(--color-muted)]">
            <input type="checkbox" checked={declineEmail} onChange={(e) => setDeclineEmail(e.target.checked)} />
            Send a short email when declining
          </label>
        </div>
        <p className="mt-3 text-[12px] text-[color:var(--color-muted)]">Pick requests in the list. Each approval makes a personal invite on Custom: Coere Premium, one account, the link works 30 days.</p>
        <div className="mt-2">
          <Status text={action.message} />
        </div>
      </Card>

      <Section
        title="Access requests"
        control={<Segmented value={filter} onChange={(v) => (setFilter(v as Filter), setPicked(new Set()))} options={FILTERS.map((f) => ({ value: f.value, label: `${f.label} ${f.value === "all" ? total : (counts[f.value] ?? 0)}` }))} />}
      >
        <div className="mb-3 flex flex-wrap items-center gap-4">
          <SearchBox value={query} onChange={setQuery} label="Search name, email or company" />
          <label className="flex items-center gap-2 text-[12px] text-[color:var(--color-muted)]">
            <input type="checkbox" checked={allShownPicked} onChange={() => setPicked(allShownPicked ? new Set() : new Set(rows.slice(0, MAX_AT_ONCE).map((r) => r.id)))} />
            Pick all shown{rows.length > MAX_AT_ONCE ? ` (first ${MAX_AT_ONCE})` : ""}
          </label>
        </div>
        <Table
          head={["Name", "Email", "Status", "Asked", "Decided", ""]}
          empty={query ? "Nothing matches that search." : filter === "pending" ? "No requests are waiting." : "No requests here yet."}
          rows={rows.map((r) => [
            <label key="name" className="flex min-w-[11rem] items-start gap-2.5">
              <input type="checkbox" className="mt-1" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Pick ${r.name}`} />
              <span>
                {r.name}
                {r.company ? <span className={quiet}>{r.company}</span> : null}
              </span>
            </label>,
            r.email,
            <span key="status" className="whitespace-nowrap">
              {ACCESS_STATUS_LABEL[r.status]}
              {r.invite ? <span className={quiet}>{inviteWord(r.invite, now)}</span> : null}
            </span>,
            <span key="asked" className="whitespace-nowrap">
              {ago(r.createdAt)}
            </span>,
            <span key="decided" className="whitespace-nowrap">
              {r.decidedAt ? day(r.decidedAt) : ""}
            </span>,
            <button key="open" type="button" className="text-[12px] text-[color:var(--color-ink)] underline decoration-[color:var(--color-muted-soft)] underline-offset-[3px]" onClick={() => setOpenId(r.id)}>
              Open
            </button>,
          ])}
        />
      </Section>
    </AdminPanel>
  );
}

function Opened({ row, now, pending, onApprove, onDecline, onClose }: { row: AccessRow; now: number; pending: boolean; onApprove: () => void; onDecline: () => void; onClose: () => void }) {
  return (
    <Card title={`Request from ${row.name}`} id="section-open-request">
      <div className="space-y-5">
        <Facts
          items={[
            { label: "Email", value: <span className="flex flex-wrap items-center gap-3">{row.email} <CopyButton value={row.email} /></span> },
            { label: "Company", value: row.company ?? "Not given" },
            { label: "Asked", value: `${day(row.createdAt)}, ${ago(row.createdAt)}` },
            { label: "Status", value: ACCESS_STATUS_LABEL[row.status] },
            ...(row.decidedAt ? [{ label: "Decided", value: `${day(row.decidedAt)}${row.decidedBy ? `, from ${DECIDED_BY_LABEL[row.decidedBy]}` : ""}` }] : []),
            ...(row.invite ? [{ label: "Invite", value: <Link href="/admin/custom" className="underline underline-offset-[3px]">{`${inviteWord(row.invite, now)}, link until ${day(row.invite.expiresAt)}`}</Link> }] : []),
            ...(row.emailedAt ? [{ label: "Approval email", value: `Sent ${day(row.emailedAt)}` }] : []),
          ]}
        />
        <div>
          <p className="mb-1.5 text-[12px] text-[color:var(--color-muted)]">What they will use Coere for</p>
          <div className="rounded-xl border p-4" style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)" }}>
            <Written text={row.useCase ?? "Not given."} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button strong type="button" disabled={pending} onClick={onApprove}>
            {row.status === "approved" ? "Send the invite again" : "Approve"}
          </Button>
          {row.status !== "declined" ? (
            <Button type="button" disabled={pending} onClick={onDecline}>
              Decline
            </Button>
          ) : null}
          <Button type="button" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Card>
  );
}
