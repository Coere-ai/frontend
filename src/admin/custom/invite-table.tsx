"use client";

import { useState } from "react";

import { editInvite, giveInvite, revokeInvite } from "@/app/(app)/admin/custom/actions";
import { filterInvites, INVITE_FILTER_LABEL, INVITE_FILTERS, INVITE_STATUS_LABEL, inviteSummary, inviteSummaryLine, planLength, type InviteFilter, type InviteRow } from "@/lib/admin/invite-rows";
import { ago, day } from "@/lib/dashboard/format";
import { localeLabels } from "@/site/i18n/locales";
import { Section, Segmented, Table } from "@/stats/panel/ui";

import { Button, Card, fieldClass, fieldStyle, Label, Status } from "../controls";
import { useAction } from "../use-action";

const quiet = "block text-[12px] text-[color:var(--color-muted)]";
const linkButton = "text-[12px] text-[color:var(--color-ink)] underline decoration-[color:var(--color-muted-soft)] underline-offset-[3px] hover:decoration-[color:var(--color-ink)] disabled:opacity-50";

type Open = { id: number; what: "edit" | "give" } | null;

const FILTERS = INVITE_FILTERS.map((f) => ({ value: f, label: INVITE_FILTER_LABEL[f] }));

/** Who claimed the invite, each with the day, or Not yet. */
function Claimed({ inv }: { inv: InviteRow }) {
  if (!inv.redemptions.length) return <span className="whitespace-nowrap text-[color:var(--color-muted)]">Not yet</span>;
  return (
    <span className="flex flex-col items-end gap-0.5">
      {inv.redemptions.map((r, i) => (
        <span key={`${r.userId}-${i}`} className="whitespace-nowrap">
          {r.userId ? (
            <a href={`/admin/users/${r.userId}`} className={linkButton}>
              {r.username ?? "An account"}
            </a>
          ) : (
            "A deleted account"
          )}
          <span className={quiet}>
            {day(r.at)}
            {r.via === "admin" ? ", given" : ""}
          </span>
        </span>
      ))}
    </span>
  );
}

/**
 * Every invite, newest first: a line counting them, a filter, what
 * happened to each (Claimed says at a glance who holds it), and the four
 * row actions.
 */
export function InviteTable({ invites, reload }: { invites: InviteRow[]; reload: () => void }) {
  const action = useAction(reload);
  const [open, setOpen] = useState<Open>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const [filter, setFilter] = useState<InviteFilter>("all");
  const picked = open ? invites.find((i) => i.id === open.id) ?? null : null;
  const shown = filterInvites(invites, filter);

  const rows = shown.map((inv) => {
    const live = inv.status !== "revoked" && inv.status !== "expired" && inv.status !== "used_up";
    return [
      <span key="name" className="block min-w-[10rem]">
        {inv.name}
        {inv.company ? <span className={quiet}>{inv.company}</span> : null}
      </span>,
      <Claimed key="claimed" inv={inv} />,
      INVITE_STATUS_LABEL[inv.status],
      <span key="opens" className="whitespace-nowrap">
        {inv.opens}
        {inv.firstOpenedAt ? <span className={quiet}>first {day(inv.firstOpenedAt)}</span> : null}
        {inv.lastOpenedAt ? <span className={quiet}>last {ago(inv.lastOpenedAt)}</span> : null}
      </span>,
      <span key="uses" className="whitespace-nowrap">
        {inv.uses} of {inv.maxUses}
      </span>,
      <span key="plan" className="whitespace-nowrap">
        {planLength(inv)}
        {inv.ceilingMicros ? <span className={quiet}>${(inv.ceilingMicros / 1_000_000).toFixed(2).replace(/\.00$/, "")} ceiling</span> : null}
      </span>,
      localeLabels[inv.lang],
      <span key="expires" className="whitespace-nowrap">
        {day(inv.expiresAt)}
      </span>,
      <span key="created" className="whitespace-nowrap">
        {day(inv.createdAt)}
      </span>,
      <span key="actions" className="flex flex-col items-end gap-1 whitespace-nowrap">
        <button
          type="button"
          className={linkButton}
          onClick={async () => {
            await navigator.clipboard.writeText(inv.link).then(() => setCopied(inv.id), () => setCopied(null));
          }}
        >
          {copied === inv.id ? "Copied" : "Copy link"}
        </button>
        <button type="button" className={linkButton} onClick={() => setOpen({ id: inv.id, what: "edit" })}>
          Edit notes
        </button>
        <button type="button" className={linkButton} disabled={!live} onClick={() => setOpen({ id: inv.id, what: "give" })}>
          Give to an account
        </button>
        <button
          type="button"
          className={linkButton}
          disabled={inv.status === "revoked" || action.pending}
          onClick={() => {
            if (window.confirm(`Revoke the invite for ${inv.name}? The link stops working. A plan it already gave stays.`)) action.run(() => revokeInvite(inv.id));
          }}
        >
          Revoke
        </button>
      </span>,
    ];
  });

  return (
    <div className="space-y-4">
      <Section title="Invites" control={<Segmented value={filter} onChange={(v) => setFilter(v as InviteFilter)} options={FILTERS} />}>
        <p className="mb-3 text-[13px] text-[color:var(--color-muted)]" data-invite-summary>
          {inviteSummaryLine(inviteSummary(invites))}
        </p>
        <Table
          head={["Name", "Claimed", "Status", "Opens", "Uses", "Plan and length", "Language", "Link expires", "Created", ""]}
          rows={rows}
          empty={invites.length ? `No invites under ${INVITE_FILTER_LABEL[filter]}.` : "No invites yet. Make the first one above."}
        />
        <div className="mt-3">
          <Status text={open ? null : action.message} />
        </div>
      </Section>

      {picked && open?.what === "edit" ? (
        <Card title={`Notes for ${picked.name}`}>
          <form
            key={picked.id}
            className="grid gap-4 md:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              action.run(() => editInvite(picked.id, form));
            }}
          >
            <div className="md:col-span-2">
              <Label htmlFor="edit-note">Personal note, shown on their page</Label>
              <textarea id="edit-note" name="note" rows={3} maxLength={600} defaultValue={picked.note ?? ""} className={`${fieldClass} resize-y`} style={fieldStyle} />
            </div>
            <div>
              <Label htmlFor="edit-company">Company or role</Label>
              <input id="edit-company" name="company" maxLength={80} defaultValue={picked.company ?? ""} className={fieldClass} style={fieldStyle} />
            </div>
            <div>
              <Label htmlFor="edit-admin-note">Admin note</Label>
              <input id="edit-admin-note" name="adminNote" maxLength={600} defaultValue={picked.adminNote ?? ""} className={fieldClass} style={fieldStyle} />
            </div>
            <div className="flex flex-wrap items-center gap-3 md:col-span-2">
              <Button strong disabled={action.pending}>
                Save notes
              </Button>
              <Button type="button" onClick={() => setOpen(null)}>
                Close
              </Button>
              <Status text={action.message} />
            </div>
          </form>
        </Card>
      ) : null}

      {picked && open?.what === "give" ? (
        <Card title={`Give the invite for ${picked.name} to an account`}>
          <form
            key={picked.id}
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              action.run(() => giveInvite(picked.id, form));
            }}
          >
            <div className="min-w-[14rem] flex-1">
              <Label htmlFor="give-username">Username of an existing account</Label>
              <input id="give-username" name="username" required autoCapitalize="none" spellCheck={false} maxLength={24} className={fieldClass} style={fieldStyle} />
            </div>
            <Button strong disabled={action.pending}>
              Give
            </Button>
            <Button type="button" onClick={() => setOpen(null)}>
              Close
            </Button>
          </form>
          <p className="mt-3 text-[12px] text-[color:var(--color-muted)]">For an account made before the invite, or a sign up whose invite did not apply. It uses one of the invite&apos;s uses.</p>
          <Status text={action.message} />
        </Card>
      ) : null}
    </div>
  );
}
