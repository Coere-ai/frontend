"use client";

import { useState } from "react";

import { editInvite, giveInvite, revokeInvite } from "@/app/(app)/admin/custom/actions";
import { inviteDot, linkLine, orderInvites, planLength, type DotTone, type InviteRow } from "@/lib/admin/invite-rows";
import { ago, day } from "@/lib/dashboard/format";
import { localeLabels } from "@/site/i18n/locales";
import { MoreMenu } from "@/stats/panel/parts";
import { EmptyCard, Section } from "@/stats/panel/ui";

import { Button, fieldClass, fieldStyle, Label, Status } from "../controls";
import { useAction } from "../use-action";

const quiet = "text-[12px] text-[color:var(--color-muted)]";
const linkClass = "text-[color:var(--color-ink)] underline decoration-[color:var(--color-muted-soft)] underline-offset-[3px] hover:decoration-[color:var(--color-ink)]";

const TONE: Record<DotTone, string> = {
  green: "var(--color-positive)",
  red: "var(--color-negative-soft)",
  grey: "var(--color-muted-soft)",
};

type Form = { id: number; what: "edit" | "give" } | null;

/** One fact in an invite's details: a quiet label over its value. */
function Fact({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : undefined}>
      <dt className={quiet}>{label}</dt>
      <dd className="mt-0.5 text-[13px] text-[color:var(--color-ink)]">{children}</dd>
    </div>
  );
}

/** Who holds the invite, each linked to their account with the day, or Not yet. */
function ClaimedBy({ inv }: { inv: InviteRow }) {
  if (!inv.redemptions.length) return <span className="text-[color:var(--color-muted)]">Not yet</span>;
  return (
    <span className="flex flex-col gap-1.5">
      {inv.redemptions.map((r, i) => (
        <span key={`${r.userId}-${i}`}>
          {r.userId ? (
            <a href={`/admin/users/${r.userId}`} className={linkClass}>
              {r.username ?? "An account"}
            </a>
          ) : (
            "A deleted account"
          )}
          <span className={`block ${quiet}`}>
            {day(r.at)}
            {r.via === "admin" ? ", given" : ""}
          </span>
        </span>
      ))}
    </span>
  );
}

/** Everything about one invite that the row leaves out. */
function Details({ inv, id }: { inv: InviteRow; id: string }) {
  const ceiling = inv.ceilingMicros ? `, $${(inv.ceilingMicros / 1_000_000).toFixed(2).replace(/\.00$/, "")} ceiling` : "";
  return (
    <div id={id} className="pr-4 pb-4 pl-9">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        <Fact label="Opens">{inv.opens}</Fact>
        <Fact label="First opened">{inv.firstOpenedAt ? day(inv.firstOpenedAt) : <span className="text-[color:var(--color-muted)]">Not yet</span>}</Fact>
        <Fact label="Last opened">{inv.lastOpenedAt ? ago(inv.lastOpenedAt) : <span className="text-[color:var(--color-muted)]">Not yet</span>}</Fact>
        <Fact label="Claimed by">
          <ClaimedBy inv={inv} />
        </Fact>
        <Fact label="Plan">
          {planLength(inv)}
          {ceiling}
        </Fact>
        <Fact label="Language">{localeLabels[inv.lang]}</Fact>
        <Fact label="Link">{linkLine(inv, day)}</Fact>
        <Fact label="Created">{day(inv.createdAt)}</Fact>
        {inv.company ? <Fact label="Company or role">{inv.company}</Fact> : null}
        {inv.maxUses > 1 ? (
          <Fact label="Uses">
            {inv.uses} of {inv.maxUses}
          </Fact>
        ) : null}
        {inv.adminNote ? (
          <Fact label="Admin note" wide>
            <span className="whitespace-pre-line">{inv.adminNote}</span>
          </Fact>
        ) : null}
      </dl>
    </div>
  );
}

/**
 * Every invite, newest first, as one quiet line each: a dot (red not
 * opened yet, green opened, grey expired or revoked), the name, and Copy
 * link. Joined after the name says an account holds it. Pressing a line
 * opens its details; the ... menu, shown on hover or focus (always on a
 * phone), holds Edit notes, Give to an account and Revoke. Invites
 * whose link ended with nobody in sit at the bottom.
 */
export function InviteTable({ invites, reload }: { invites: InviteRow[]; reload: () => void }) {
  const action = useAction(reload);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [form, setForm] = useState<Form>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const shown = orderInvites(invites);

  const openForm = (id: number, what: "edit" | "give") => {
    action.clear();
    setForm({ id, what });
  };

  return (
    <Section title="Invites">
      {shown.length ? (
        <ul className="rounded-2xl border" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }} data-invite-list>
          {shown.map((inv, n) => {
            const dot = inviteDot(inv);
            const open = expanded === inv.id;
            const live = inv.status !== "revoked" && inv.status !== "expired" && inv.status !== "used_up";
            const toggle = () => setExpanded(open ? null : inv.id);
            const detailsId = `invite-${inv.id}-details`;
            const round = `${n === 0 ? "rounded-t-2xl" : ""} ${n === shown.length - 1 && !open && form?.id !== inv.id ? "rounded-b-2xl" : ""}`;
            return (
              <li key={inv.id} className={n ? "border-t" : undefined} style={{ borderColor: "var(--color-rule-subtle)" }} data-invite-row={dot.word ?? dot.label ?? ""}>
                <div className={`group flex min-h-14 cursor-pointer items-center gap-2 py-2 pr-2 pl-4 transition-colors hover:bg-[color:var(--color-canvas-soft)] ${round}`} onClick={toggle}>
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={open ? detailsId : undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle();
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-muted)]"
                  >
                    {dot.label ? (
                      <span role="img" aria-label={dot.label} title={dot.label} className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE[dot.tone] }} />
                    ) : (
                      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE[dot.tone] }} />
                    )}
                    <span className={`truncate text-[14px] ${dot.tone === "grey" ? "text-[color:var(--color-muted)]" : "text-[color:var(--color-ink)]"}`}>{inv.name}</span>
                    {dot.word ? <span className={`shrink-0 ${quiet}`}>{dot.word}</span> : null}
                  </button>
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      await navigator.clipboard.writeText(inv.link).then(
                        () => setCopied(inv.id),
                        () => setCopied(null),
                      );
                    }}
                    aria-label={copied === inv.id ? `Copied, link for ${inv.name}` : `Copy link for ${inv.name}`}
                    className="shrink-0 rounded-lg px-2.5 py-1.5 text-[13px] whitespace-nowrap text-[color:var(--color-muted)] transition-colors hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)]"
                  >
                    {copied === inv.id ? "Copied" : "Copy link"}
                  </button>
                  {/* The ... shows while the row is hovered or focused, while open, and always on a phone width or where nothing hovers. */}
                  <span className="shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 has-[[aria-expanded=true]]:opacity-100 max-sm:opacity-100 [@media(hover:none)]:opacity-100">
                    <MoreMenu
                      label={`More for ${inv.name}`}
                      items={[
                        { label: "Edit notes", onSelect: () => openForm(inv.id, "edit") },
                        { label: "Give to an account", disabled: !live, onSelect: () => openForm(inv.id, "give") },
                        {
                          label: "Revoke",
                          danger: true,
                          disabled: inv.status === "revoked" || action.pending,
                          onSelect: () => {
                            if (window.confirm(`Revoke the invite for ${inv.name}? The link stops working. A plan it already gave stays.`)) {
                              setForm(null);
                              action.run(() => revokeInvite(inv.id));
                            }
                          },
                        },
                      ]}
                    />
                  </span>
                </div>

                {open ? <Details inv={inv} id={detailsId} /> : null}

                {form?.id === inv.id && form.what === "edit" ? (
                  <form
                    key={`edit-${inv.id}`}
                    className="grid gap-4 border-t px-4 py-4 sm:pl-9 md:grid-cols-2"
                    style={{ borderColor: "var(--color-rule-subtle)" }}
                    aria-label={`Notes for ${inv.name}`}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const data = new FormData(e.currentTarget);
                      action.run(() => editInvite(inv.id, data));
                    }}
                  >
                    <div className="md:col-span-2">
                      <Label htmlFor="edit-note">Personal note, shown on their page</Label>
                      <textarea id="edit-note" name="note" rows={3} maxLength={600} defaultValue={inv.note ?? ""} className={`${fieldClass} resize-y`} style={fieldStyle} />
                    </div>
                    <div>
                      <Label htmlFor="edit-company">Company or role</Label>
                      <input id="edit-company" name="company" maxLength={80} defaultValue={inv.company ?? ""} className={fieldClass} style={fieldStyle} />
                    </div>
                    <div>
                      <Label htmlFor="edit-admin-note">Admin note</Label>
                      <input id="edit-admin-note" name="adminNote" maxLength={600} defaultValue={inv.adminNote ?? ""} className={fieldClass} style={fieldStyle} />
                    </div>
                    <div className="flex flex-wrap items-center gap-3 md:col-span-2">
                      <Button strong disabled={action.pending}>
                        Save notes
                      </Button>
                      <Button type="button" onClick={() => setForm(null)}>
                        Close
                      </Button>
                      <Status text={action.message} />
                    </div>
                  </form>
                ) : null}

                {form?.id === inv.id && form.what === "give" ? (
                  <form
                    key={`give-${inv.id}`}
                    className="border-t px-4 py-4 sm:pl-9"
                    style={{ borderColor: "var(--color-rule-subtle)" }}
                    aria-label={`Give the invite for ${inv.name} to an account`}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const data = new FormData(e.currentTarget);
                      action.run(() => giveInvite(inv.id, data));
                    }}
                  >
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="min-w-[14rem] flex-1">
                        <Label htmlFor="give-username">Username of an existing account</Label>
                        <input id="give-username" name="username" required autoCapitalize="none" spellCheck={false} maxLength={24} className={fieldClass} style={fieldStyle} />
                      </div>
                      <Button strong disabled={action.pending}>
                        Give
                      </Button>
                      <Button type="button" onClick={() => setForm(null)}>
                        Close
                      </Button>
                    </div>
                    <p className={`mt-3 block ${quiet}`}>For an account made before the invite, or a sign up whose invite did not apply. It uses one of the invite&apos;s uses.</p>
                    <Status text={action.message} />
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyCard>No invites yet. Make the first one above.</EmptyCard>
      )}
      <div className="mt-3">
        <Status text={form ? null : action.message} />
      </div>
    </Section>
  );
}
