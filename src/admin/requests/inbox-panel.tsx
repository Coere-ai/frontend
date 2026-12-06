"use client";

import { useEffect, useMemo, useState } from "react";

import { setContactStatus } from "@/app/(app)/admin/inbox/actions";
import type { InboxPayload } from "@/lib/admin/requests";
import { CONTACT_STATUS_LABEL, replyHref, searchRows, TOPIC_LABEL, type ContactRow, type ContactStatus } from "@/lib/admin/requests-rows";
import { ago, day } from "@/lib/dashboard/format";
import { MoreMenu, StatusDot, type DotTone } from "@/stats/panel/parts";
import { Section, Segmented, Table } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { Button, Card, Status } from "../controls";
import { useAction } from "../use-action";
import { useAdminData } from "../use-admin-data";
import { CopyButton, Facts, filterLabel, firstLine, NeedsMigration, SearchBox, Written } from "./parts";

const TONE: Record<ContactStatus, DotTone> = { new: "accent", read: "muted", replied: "positive", archived: "muted" };

type Filter = "open" | ContactStatus | "all";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "new", label: "New" },
  { value: "read", label: "Read" },
  { value: "replied", label: "Replied" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
];

const NEXT: Array<{ status: ContactStatus; label: string }> = [
  { status: "replied", label: "Mark replied" },
  { status: "read", label: "Mark read" },
  { status: "new", label: "Mark new" },
  { status: "archived", label: "Archive" },
];

/**
 * /admin/inbox: what people sent from the Contact form, newest first. Open
 * hides the archived. Opening a new one marks it Read. Reply opens the
 * admin's own mail app with the message quoted; Mark replied after.
 */
export function InboxPanel() {
  const { data, error, reload } = useAdminData<InboxPayload>("/api/admin/inbox");
  const action = useAction(reload);
  const [filter, setFilter] = useState<Filter>("open");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);

  const rows = useMemo(() => {
    const all = data?.rows ?? [];
    const byStatus = filter === "all" ? all : filter === "open" ? all.filter((r) => r.status !== "archived") : all.filter((r) => r.status === filter);
    return searchRows(byStatus, query, (r) => `${r.name} ${r.email} ${r.company ?? ""} ${r.message} ${TOPIC_LABEL[r.topic] ?? r.topic}`);
  }, [data, filter, query]);
  const opened = data?.rows.find((r) => r.id === openId) ?? null;

  // Opening a new request marks it Read, once.
  const { run } = action;
  useEffect(() => {
    if (opened?.status === "new") run(() => setContactStatus(opened.id, "read"));
  }, [opened?.id, opened?.status, run]);

  const counts = data?.counts ?? {};
  const label = (f: { value: Filter; label: string }) => {
    const n = f.value === "all" ? Object.values(counts).reduce((a, b) => a + b, 0) : f.value === "open" ? (counts.new ?? 0) + (counts.read ?? 0) + (counts.replied ?? 0) : (counts[f.value] ?? 0);
    return filterLabel(f.label, n, f.value === "new");
  };

  return (
    <AdminPanel title="Inbox" ready={!!data} error={error} reload={reload}>
      {data?.needsMigration ? <NeedsMigration /> : null}
      <Section title="Contact requests" control={<Segmented value={filter} onChange={(v) => setFilter(v as Filter)} options={FILTERS.map((f) => ({ value: f.value, label: label(f) }))} />}>
        <div className="mb-3">
          <SearchBox value={query} onChange={setQuery} label="Search name, email or message" />
        </div>
        <Table
          left={4}
          head={["From", "Topic", "Message", "Status", "Received"]}
          empty={query ? "Nothing matches that search." : "No contact requests here yet."}
          onRowClick={(i) => setOpenId((cur) => (cur === rows[i]?.id ? null : (rows[i]?.id ?? null)))}
          open={opened ? rows.findIndex((r) => r.id === opened.id) : null}
          detail={() => (opened ? <Opened row={opened} pending={action.pending} message={action.message} onStatus={(s) => action.run(() => setContactStatus(opened.id, s))} onClose={() => setOpenId(null)} /> : null)}
          rows={rows.map((r) => [
            <span key="from" className={`block min-w-[8rem] ${r.status === "new" ? "font-medium" : ""}`} title={r.email}>
              {r.name}
            </span>,
            TOPIC_LABEL[r.topic] ?? r.topic,
            <span key="msg" className="block max-w-[22rem] truncate text-left text-[color:var(--color-muted)]">
              {firstLine(r.message)}
            </span>,
            <StatusDot key="status" tone={TONE[r.status]}>
              {CONTACT_STATUS_LABEL[r.status]}
            </StatusDot>,
            <span key="at" className="whitespace-nowrap">
              {ago(r.createdAt)}
            </span>,
          ])}
        />
      </Section>
    </AdminPanel>
  );
}

function Opened({ row, pending, message, onStatus, onClose }: { row: ContactRow; pending: boolean; message: string | null; onStatus: (s: ContactStatus) => void; onClose: () => void }) {
  return (
    <Card title={`From ${row.name}`} id="section-open-request">
      <div className="space-y-5">
        <Facts
          items={[
            { label: "Email", value: <span className="flex flex-wrap items-center gap-3">{row.email} <CopyButton value={row.email} /></span> },
            { label: "Company", value: row.company ?? "Not given" },
            { label: "Topic", value: TOPIC_LABEL[row.topic] ?? row.topic },
            { label: "Received", value: `${day(row.createdAt)}, ${ago(row.createdAt)}` },
            { label: "Status", value: CONTACT_STATUS_LABEL[row.status] },
            { label: "Replied", value: row.repliedAt ? day(row.repliedAt) : "Not yet" },
          ]}
        />
        <div className="rounded-lg p-4" style={{ background: "var(--color-canvas-soft)" }}>
          <Written text={row.message} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={replyHref(row)}
            className="rounded-lg border px-3 py-1.5 text-[13px] font-medium hover:opacity-90"
            style={{ background: "var(--color-accent)", borderColor: "var(--color-accent)", color: "var(--color-on-ink)" }}
          >
            Reply
          </a>
          {row.status !== "replied" ? (
            <Button type="button" disabled={pending} onClick={() => onStatus("replied")}>
              Mark replied
            </Button>
          ) : null}
          <Button type="button" onClick={onClose}>
            Close
          </Button>
          <MoreMenu
            label="Request: more"
            items={NEXT.filter((n) => n.status !== row.status && n.status !== "replied").map((n) => ({ label: n.label, disabled: pending, onSelect: () => onStatus(n.status) }))}
          />
        </div>
        <Status text={message} />
      </div>
    </Card>
  );
}
