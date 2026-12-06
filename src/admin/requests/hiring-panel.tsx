"use client";

import { useMemo, useState } from "react";

import { deleteApplication, saveApplicationNotes, setApplicationStatus } from "@/app/(app)/admin/hiring/actions";
import type { HiringPayload } from "@/lib/admin/requests";
import { HIRING_STATUS_LABEL, HIRING_STATUSES, safeLink, searchRows, type ApplicationRow, type HiringStatus } from "@/lib/admin/requests-rows";
import { ago, bytes, day } from "@/lib/dashboard/format";
import { roles, type RoleSlug } from "@/site/content/roles";
import { MoreMenu, StatusDot, type DotTone } from "@/stats/panel/parts";
import { Section, Segmented, Table } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { Button, Card, fieldClass, fieldStyle, Label, Status } from "../controls";
import { useAction } from "../use-action";
import { useAdminData } from "../use-admin-data";
import { CopyButton, Facts, filterLabel, NeedsMigration, SearchBox, Written } from "./parts";

const TONE: Record<HiringStatus, DotTone> = { new: "accent", reviewing: "warning", interview: "warning", offer: "positive", rejected: "muted" };

type RoleFilter = RoleSlug | "all";
type StatusFilter = HiringStatus | "all";

/**
 * /admin/hiring: applications by role and status. Open one for its details,
 * the resume (a 60 second signed link to the private bucket), the team's
 * notes and its status. Each is deleted with its resume 12 months after it
 * came, or at once with Delete.
 */
export function HiringPanel() {
  const { data, error, reload } = useAdminData<HiringPayload>("/api/admin/hiring");
  const action = useAction(reload);
  const [role, setRole] = useState<RoleFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);

  const rows = useMemo(() => {
    const all = data?.rows ?? [];
    const kept = all.filter((r) => (role === "all" || r.role === role) && (status === "all" || r.status === status));
    return searchRows(kept, query, (r) => `${r.name} ${r.email} ${r.link ?? ""} ${r.why ?? ""} ${r.notes ?? ""}`);
  }, [data, role, status, query]);
  const opened = data?.rows.find((r) => r.id === openId) ?? null;

  const counts = data?.counts ?? {};
  const count = (r: RoleFilter, s: StatusFilter) =>
    Object.entries(counts)
      .filter(([k]) => {
        const [kr, ks] = k.split(":");
        return (r === "all" || kr === r) && (s === "all" || ks === s);
      })
      .reduce((a, [, n]) => a + n, 0);

  const roleOptions = [{ value: "all", label: "All roles" }, ...roles.map((x) => ({ value: x.slug, label: x.title }))];
  const statusOptions = [{ value: "all", label: "Any status" }, ...HIRING_STATUSES.map((s) => ({ value: s, label: filterLabel(HIRING_STATUS_LABEL[s], count(role, s), s === "new") }))];

  return (
    <AdminPanel title="Hiring" ready={!!data} error={error} reload={reload} control={<Segmented value={role} onChange={(v) => setRole(v as RoleFilter)} options={roleOptions} />}>
      {data?.needsMigration ? <NeedsMigration /> : null}
      <Section title="Applications" control={<Segmented value={status} onChange={(v) => setStatus(v as StatusFilter)} options={statusOptions} />}>
        <div className="mb-3">
          <SearchBox value={query} onChange={setQuery} label="Search name, email, link or notes" />
        </div>
        <Table
          left={3}
          head={["Applicant", "Role", "Status", "Applied"]}
          empty={query ? "Nothing matches that search." : "No applications here yet."}
          onRowClick={(i) => setOpenId((cur) => (cur === rows[i]?.id ? null : (rows[i]?.id ?? null)))}
          open={opened ? rows.findIndex((r) => r.id === opened.id) : null}
          detail={() => (opened ? (
              <Opened
                key={opened.id}
                row={opened}
                pending={action.pending}
                message={action.message}
                onStatus={(s) => action.run(() => setApplicationStatus(opened.id, s))}
                onNotes={(notes) => action.run(() => saveApplicationNotes(opened.id, notes))}
                onDelete={() => {
                  if (!window.confirm(`Delete the application from ${opened.name} and their resume? This cannot be undone.`)) return;
                  action.run(async () => {
                    const r = await deleteApplication(opened.id);
                    if (r.ok) setOpenId(null);
                    return r;
                  });
                }}
                onClose={() => setOpenId(null)}
              />
            ) : null)}
          rows={rows.map((r) => [
            <span key="who" className={`block min-w-[8rem] ${r.status === "new" ? "font-medium" : ""}`} title={r.email}>
              {r.name}
            </span>,
            r.roleTitle,
            <StatusDot key="status" tone={TONE[r.status]}>
              {HIRING_STATUS_LABEL[r.status]}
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

function Opened({
  row,
  pending,
  message,
  onStatus,
  onNotes,
  onDelete,
  onClose,
}: {
  row: ApplicationRow;
  pending: boolean;
  message: string | null;
  onStatus: (s: HiringStatus) => void;
  onNotes: (notes: string) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [notes, setNotes] = useState(row.notes ?? "");
  const link = safeLink(row.link);
  return (
    <Card title={`${row.name}, ${row.roleTitle}`} id="section-open-application">
      <div className="space-y-5">
        <Facts
          items={[
            { label: "Email", value: <span className="flex flex-wrap items-center gap-3">{row.email} <CopyButton value={row.email} /></span> },
            {
              label: "Link",
              value: link ? (
                <a href={link} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-[3px]">
                  {link}
                </a>
              ) : (
                "Not given"
              ),
            },
            {
              label: "Resume",
              value: (
                <a href={`/api/admin/hiring/${row.id}/resume`} className="underline underline-offset-[3px]">
                  Download the {row.resumeType} ({bytes(row.resumeBytes)})
                </a>
              ),
            },
            { label: "Applied", value: `${day(row.createdAt)}, ${ago(row.createdAt)}` },
            { label: "Kept until", value: day(row.deleteAfter) },
          ]}
        />
        <div>
          <p className="mb-1.5 text-[12px] text-[color:var(--color-muted)]">Why Coere</p>
          <div className="rounded-lg p-4" style={{ background: "var(--color-canvas-soft)" }}>
            <Written text={row.why ?? "Not given."} />
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-[12px] text-[color:var(--color-muted)]">Status</p>
          <Segmented value={row.status} onChange={(v) => !pending && v !== row.status && onStatus(v as HiringStatus)} options={HIRING_STATUSES.map((s) => ({ value: s, label: HIRING_STATUS_LABEL[s] }))} />
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onNotes(notes);
          }}
        >
          <Label htmlFor="hiring-notes">Notes for the team</Label>
          <textarea id="hiring-notes" rows={4} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} className={`${fieldClass} resize-y`} style={fieldStyle} />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button strong disabled={pending || notes === (row.notes ?? "")}>
              Save notes
            </Button>
            <Button type="button" onClick={onClose}>
              Close
            </Button>
            <MoreMenu label="Application: more" items={[{ label: "Delete the application", danger: true, disabled: pending, onSelect: onDelete }]} />
          </div>
        </form>
        <Status text={message} />
      </div>
    </Card>
  );
}
