"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { sendCampaignChunk, setCampaign, startCampaign } from "@/app/(app)/admin/email/campaign-actions";
import { Select } from "@/components/ui/select";
import { CONFIRM_OVER, CONFIRM_WORD, type AudienceSpec, type WaitlistList } from "@/lib/email/campaign/audience";
import type { CampaignTotals, AudiencePreview } from "@/lib/email/campaign/server";
import type { StudioPayload } from "@/lib/email/campaign/studio";
import { whole } from "@/lib/dashboard/format";
import { Segmented } from "@/stats/panel/ui";

import { Button, Card, fieldClass, fieldStyle, Label, Status } from "../controls";
import { useAdminData } from "../use-admin-data";

import { CampaignFunnel } from "./campaign-funnel";
import { EmailPreview } from "./preview";

/**
 * The Send tab: pick a template and an audience, see how many it reaches
 * after the exclusions and a masked sample, then a confirmation with every
 * fact of the send (a typed SEND past 50 addresses). Once it starts, this
 * page sends it a chunk at a time and shows the progress. With the page
 * closed the send waits (there is no runner of its own); opening the
 * campaign again carries on from the addresses left. Sends start now: there is no scheduling (docs/decisions.md).
 */

const KINDS = [
  { value: "waitlist", label: "Waitlist" },
  { value: "accounts", label: "Accounts" },
  { value: "invites", label: "Invited people" },
  { value: "pasted", label: "Pasted list" },
];

const LISTS: { value: WaitlistList; label: string; description: string }[] = [
  { value: "all", label: "Everyone on the waitlist", description: "Developers, Coere Connect and Coere for Teams, each address once" },
  { value: "developers", label: "Developers", description: "The developer waitlist" },
  { value: "connect", label: "Coere Connect", description: "Interest from /install" },
  { value: "teams", label: "Coere for Teams", description: "Interest from /try-teams" },
];

const muted = "text-[12px] text-[color:var(--color-muted)]";

/** Who the emails come from: EMAIL_FROM, or in a local run where they stay. */
function fromLine(studio: StudioPayload | null): string {
  if (!studio) return "";
  if (studio.mode === "sink") return "A local run: emails stay on this machine";
  return studio.from ?? "Not set up";
}

interface TemplatesList {
  needsMigration: boolean;
  templates: { id: string; name: string; subject: string }[];
}

function specOf(kind: string, list: WaitlistList, plan: string, verified: boolean, pasted: string): AudienceSpec {
  if (kind === "accounts") return { kind: "accounts", plan: plan === "any" ? null : plan, verifiedOnly: verified };
  if (kind === "invites") return { kind: "invites" };
  if (kind === "pasted") return { kind: "pasted", text: pasted };
  return { kind: "waitlist", list };
}

/** Who an audience leaves out, by reason, in one line; null when nobody. */
function leftOut(p: AudiencePreview): string | null {
  const parts = [
    [p.excluded.suppressed, "unsubscribed, bounced or marked as spam"],
    [p.excluded.duplicate, "listed twice"],
    [p.excluded.noEmail, "with no address Coere can send to"],
    [p.excluded.suspended, "suspended"],
  ].filter(([n]) => (n as number) > 0) as [number, string][];
  return parts.length ? `${whole(p.excludedTotal)} left out: ${parts.map(([n, why]) => `${whole(n)} ${why}`).join(", ")}.` : null;
}

function Exclusions({ p }: { p: AudiencePreview }) {
  return <p className={muted}>{leftOut(p) ?? "Nobody left out."}</p>;
}

export function SendTab({ studio, templateId, onSetup }: { studio: StudioPayload | null; templateId: string | null; onSetup: () => void }) {
  const templates = useAdminData<TemplatesList>("/api/admin/email/templates", { poll: false });
  const [chosen, setTemplate] = useState<string>(templateId ?? "");
  const [kind, setKind] = useState("waitlist");
  const [list, setList] = useState<WaitlistList>("all");
  const [plan, setPlan] = useState("any");
  const [verified, setVerified] = useState(true);
  const [pasted, setPasted] = useState("");
  const [answer, setPreview] = useState<(AudiencePreview & { key: string }) | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [running, setRunning] = useState<string | null>(null);
  // A campaign still sending opens on its own once per visit to Send, never again after Back.
  const [visited, setVisited] = useState(false);
  const openCampaign = useCallback((id: string) => {
    setVisited(true);
    setRunning(id);
  }, []);
  const dialog = useRef<HTMLDialogElement>(null);

  const template = chosen || templates.data?.templates[0]?.id || "";
  const spec = specOf(kind, list, plan, verified, pasted);
  const specKey = JSON.stringify(spec);
  // An answer counts only for the audience it was asked for.
  const preview = answer && answer.key === specKey ? answer : null;

  const check = useCallback(async (body: string) => {
    setChecking(true);
    setPreviewError(null);
    const res = await fetch("/api/admin/email/audience", { method: "POST", headers: { "content-type": "application/json" }, body }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as (AudiencePreview & { error?: string }) | null;
    setChecking(false);
    if (!res?.ok || !data || data.error) {
      setPreview(null);
      setPreviewError(data?.error ?? "Could not count that audience.");
      return;
    }
    setPreview({ ...data, key: body });
  }, []);

  // Every audience but a pasted list counts itself as it changes.
  useEffect(() => {
    if (kind === "pasted") return;
    const t = setTimeout(() => void check(specKey), 250);
    return () => clearTimeout(t);
  }, [kind, specKey, check]);

  const picked = templates.data?.templates.find((t) => t.id === template) ?? null;
  const full = useAdminData<{ html: string; preheader: string | null; subject: string }>(template ? `/api/admin/email/templates/${template}` : null, { poll: false });
  const canSend = Boolean(picked && preview && preview.count > 0 && studio && studio.mode !== "off" && studio.migrated && studio.canSign);

  if (running) return <CampaignProgress id={running} onDone={() => setRunning(null)} />;

  return (
    <div className="space-y-6">
      <ResumeList onOpen={openCampaign} auto={!visited} />

      <div className="grid gap-5 lg:grid-cols-2 [&>*]:min-w-0">
        <Card title="1. The template">
          <div className="space-y-3">
            <div>
              <Label htmlFor="send-template">Template</Label>
              {templates.data && templates.data.templates.length > 0 ? (
                <Select tone="panel" id="send-template" name="template" value={template} onChange={setTemplate} options={templates.data.templates.map((t) => ({ value: t.id, label: t.name, description: t.subject }))} />
              ) : (
                <p className={muted}>{templates.data ? "Save a template on the Templates tab first." : "Loading…"}</p>
              )}
            </div>
            {picked ? (
              <p className={muted}>
                Subject: <span className="text-[color:var(--color-ink)]">{picked.subject}</span>
              </p>
            ) : null}
            <p className={muted}>
              From: <span className="text-[color:var(--color-ink)]">{fromLine(studio)}</span>
            </p>
            {full.data && full.current ? (
              <EmailPreview subject={full.data.subject} preheader={full.data.preheader ?? ""} html={full.data.html} postal={studio?.postalAddress ?? ""} height={760} controls={false} inbox={false} />
            ) : null}
          </div>
        </Card>

        <Card title="2. The audience">
          <div className="space-y-3">
            <Segmented value={kind} onChange={setKind} options={KINDS} />
            {kind === "waitlist" ? (
              <div>
                <Label htmlFor="send-list">List</Label>
                <Select tone="panel" id="send-list" name="list" value={list} onChange={(v) => setList(v as WaitlistList)} options={LISTS} />
              </div>
            ) : null}
            {kind === "accounts" ? (
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <div>
                  <Label htmlFor="send-plan">Plan</Label>
                  <Select tone="panel" id="send-plan" name="plan" value={plan} onChange={setPlan} options={[{ value: "any", label: "Any plan" }, ...(studio?.plans ?? []).map((p) => ({ value: p.id, label: p.name }))]} />
                </div>
                <label className="flex items-center gap-2 pb-1.5 text-[13px] text-[color:var(--color-ink)]">
                  <input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} className="accent-[color:var(--color-accent)]" />
                  Verified email only
                </label>
              </div>
            ) : null}
            {kind === "invites" ? <p className={muted}>Everyone who made an account with a personal invite from Custom.</p> : null}
            {kind === "pasted" ? (
              <div className="space-y-2">
                <Label htmlFor="send-pasted">Addresses, one per line or split by commas. Up to 5,000.</Label>
                <textarea id="send-pasted" rows={6} value={pasted} onChange={(e) => setPasted(e.target.value)} className={`${fieldClass} font-mono`} style={fieldStyle} placeholder={"maya@fernhillcreative.co\nsam@fernhillcreative.co"} />
                <Button type="button" disabled={checking || !pasted.trim()} onClick={() => void check(specKey)}>
                  {checking ? "Counting" : "Count these addresses"}
                </Button>
              </div>
            ) : null}

            <div className="rounded-xl border p-4" style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)" }} aria-live="polite">
              {preview ? (
                <div className="space-y-2">
                  <p className="text-[13px] text-[color:var(--color-muted)]">{preview.label}</p>
                  <p className="text-[28px] leading-none font-medium text-[color:var(--color-ink)] tabular-nums">
                    {whole(preview.count)} <span className="text-[14px] font-normal text-[color:var(--color-muted)]">{preview.count === 1 ? "address" : "addresses"}</span>
                  </p>
                  <Exclusions p={preview} />
                  {preview.capped ? <p className={muted}>The list stops at 100,000 addresses.</p> : null}
                  {preview.sample.length ? (
                    <ul className="flex flex-wrap gap-x-4 gap-y-1 pt-1">
                      {preview.sample.map((s, i) => (
                        <li key={i} className="font-mono text-[12px] text-[color:var(--color-ink)]">
                          {s.email}
                          {s.firstName ? <span className="text-[color:var(--color-muted)]"> ({s.firstName})</span> : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : (
                <p className={muted}>{previewError ?? (checking ? "Counting…" : kind === "pasted" ? "Paste addresses and count them." : "Counting…")}</p>
              )}
            </div>
          </div>
        </Card>
      </div>

      {studio && !studio.postalAddress ? (
        <p role="alert" className="rounded-xl border p-4 text-[13px] text-[color:var(--color-ink)]" style={{ borderColor: "var(--color-negative)", background: "var(--color-surface)" }}>
          Campaign emails have no postal address yet, and the law in the US and many other places asks for one.{" "}
          <button type="button" onClick={onSetup} className="underline underline-offset-2">
            Set it on the Setup tab
          </button>
          .
        </p>
      ) : null}
      {studio && studio.mode === "off" ? <p role="alert" className="text-[13px] text-[color:var(--color-ink)]">Email is not set up: set {studio.missing.join(" and ")} and deploy again.</p> : null}
      {studio && !studio.migrated ? <p role="alert" className="text-[13px] text-[color:var(--color-ink)]">Campaigns turn on once migration 20261211000000_admin_round has run.</p> : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" strong disabled={!canSend} onClick={() => dialog.current?.showModal()}>
          Review and send
        </Button>
        <span className={muted}>Sends start now. Nothing goes until you confirm.</span>
      </div>

      <ConfirmDialog
        dialog={dialog}
        template={picked}
        preview={preview}
        studio={studio}
        onStart={async (confirm) => {
          if (!picked) return { ok: false, error: "Pick a template." };
          const r = await startCampaign({ templateId: picked.id, audience: spec, confirm, count: preview?.count }).catch(() => ({ ok: false as const, error: "That did not reach the server. Try again." }));
          if (r.ok && r.id) {
            dialog.current?.close();
            openCampaign(r.id);
          }
          return r;
        }}
      />
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3 border-t py-2.5 first:border-t-0" style={{ borderColor: "var(--color-rule-subtle)" }}>
      <dt className="text-[12px] text-[color:var(--color-muted)]">{label}</dt>
      <dd className="min-w-0 text-[13px] break-words text-[color:var(--color-ink)]">{children}</dd>
    </div>
  );
}

function ConfirmDialog({
  dialog,
  template,
  preview,
  studio,
  onStart,
}: {
  dialog: React.RefObject<HTMLDialogElement | null>;
  template: { id: string; name: string; subject: string } | null;
  preview: AudiencePreview | null;
  studio: StudioPayload | null;
  onStart: (confirm: string) => Promise<{ ok: boolean; error?: string; notice?: string }>;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const count = preview?.count ?? 0;
  const needsWord = count > CONFIRM_OVER;
  return (
    <dialog
      ref={dialog}
      aria-labelledby="send-confirm-title"
      onClose={() => {
        setTyped("");
        setMessage(null);
      }}
      className="stats m-auto w-[min(560px,calc(100vw-32px))] rounded-2xl border p-0 backdrop:bg-black/60"
      style={{ borderColor: "var(--color-border)", background: "var(--color-surface)", color: "var(--color-ink)" }}
    >
      <form
        method="dialog"
        className="space-y-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await onStart(typed);
          setBusy(false);
          if (!r.ok) setMessage(r.error ?? "That did not work.");
        }}
      >
        <div>
          <h2 id="send-confirm-title" className="text-[20px] font-medium">
            Send {whole(count)} {count === 1 ? "email" : "emails"}?
          </h2>
          <p className="mt-1 text-[13px] text-[color:var(--color-muted)]">Read it once more. Once it starts, an email that went cannot be called back.</p>
        </div>
        <dl className="rounded-xl border px-4 py-1" style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)" }}>
          <Fact label="Template">{template?.name}</Fact>
          <Fact label="Subject">{template?.subject}</Fact>
          <Fact label="From">{fromLine(studio)}</Fact>
          <Fact label="Audience">{preview?.label}</Fact>
          <Fact label="Recipients">{whole(count)}</Fact>
          <Fact label="Left out">{preview ? (leftOut(preview) ?? "Nobody") : ""}</Fact>
          <Fact label="Postal address">{studio?.postalAddress || <span style={{ color: "var(--color-negative)" }}>Not set. Set it on the Setup tab first.</span>}</Fact>
        </dl>
        {needsWord ? (
          <div>
            <Label htmlFor="send-confirm-word">
              Type {CONFIRM_WORD} to send to more than {CONFIRM_OVER} addresses
            </Label>
            <input id="send-confirm-word" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} className={`${fieldClass} font-mono`} style={fieldStyle} />
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" onClick={() => dialog.current?.close()} autoFocus>
            Cancel
          </Button>
          <Button strong disabled={busy || (needsWord && typed.trim() !== CONFIRM_WORD)}>
            {busy ? "Starting" : `Send to ${whole(count)}`}
          </Button>
        </div>
        <Status text={message} />
      </form>
    </dialog>
  );
}

/**
 * Campaigns still sending or paused, to carry on with. One still sending
 * (started from the assistant, or left when a page closed) opens on its
 * own once, so opening Send carries it on.
 */
function ResumeList({ onOpen, auto }: { onOpen: (id: string) => void; auto: boolean }) {
  const { data } = useAdminData<{ campaigns: CampaignTotals[] }>("/api/admin/email/outbound?kind=campaign&page=1&days=90");
  const open = (data?.campaigns ?? []).filter((c) => c.status === "sending" || c.status === "paused");
  const carried = useRef(false);
  useEffect(() => {
    if (carried.current || !data || !auto) return;
    carried.current = true;
    const sending = data.campaigns.find((c) => c.status === "sending");
    if (sending) onOpen(sending.id);
  }, [data, onOpen, auto]);
  if (open.length === 0) return null;
  return (
    <Card title="Not finished">
      <ul className="space-y-2">
        {open.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[13px] text-[color:var(--color-ink)]">
              {c.name} <span className="text-[color:var(--color-muted)]">{c.status === "paused" ? "paused" : "sending"}, {whole(c.sent + c.failed)} of {whole(c.recipients)} done</span>
            </span>
            <Button type="button" onClick={() => onOpen(c.id)}>
              Open
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * A campaign on its way: this page asks the server for the next chunk again
 * and again while it says sending, waits a little when Resend asks, and
 * shows the progress and the totals as they come.
 */
export function CampaignProgress({ id, onDone }: { id: string; onDone: () => void }) {
  const [totals, setTotals] = useState<CampaignTotals | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [driving, setDriving] = useState(true);
  const [busy, setBusy] = useState(false);

  const read = useCallback(async () => {
    const res = await fetch(`/api/admin/email/campaigns/${id}`, { cache: "no-store" }).catch(() => null);
    const t = (await res?.json().catch(() => null)) as CampaignTotals | null;
    if (res?.ok && t && t.id) setTotals(t);
    return t;
  }, [id]);

  useEffect(() => {
    let live = true;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void (async () => {
      await read();
      while (live && driving) {
        const r = await sendCampaignChunk(id).catch(() => ({ ok: false as const, error: "The connection dropped. Trying again." }));
        if (!live) return;
        await read();
        if (!r.ok) {
          setNote(r.error);
          await wait(4000);
          continue;
        }
        const state = r.report.state;
        if (state === "not_set_up") {
          setNote("Email is not set up, or unsubscribe links cannot be signed. Nothing more goes.");
          return;
        }
        if (state === "done" || state === "paused" || state === "cancelled" || state === "missing") {
          setNote(state === "done" ? "Every address has had its turn." : state === "paused" ? "Paused." : state === "cancelled" ? "Stopped." : "That campaign is gone.");
          setDriving(false);
          return;
        }
        setNote(state === "waiting" ? "Resend asked for a pause. Carrying on in a few seconds." : state === "busy" ? "Another page is sending a batch of this campaign. Carrying on once it is done, at most a minute." : null);
        await wait(state === "waiting" ? 5000 : state === "busy" ? 3000 : 400);
      }
    })();
    return () => {
      live = false;
    };
  }, [id, driving, read]);

  // After the send, keep the totals fresh as deliveries and opens come in.
  useEffect(() => {
    if (driving) return;
    const t = setInterval(() => void read(), 15_000);
    return () => clearInterval(t);
  }, [driving, read]);

  const done = totals ? totals.sent + totals.failed : 0;
  const pct = totals && totals.recipients > 0 ? Math.round((done / totals.recipients) * 100) : 0;

  async function change(status: "paused" | "sending" | "cancelled") {
    setBusy(true);
    const r = await setCampaign(id, status).catch(() => ({ ok: false as const, error: "That did not reach the server." }));
    setBusy(false);
    setNote(r.ok ? r.notice : r.error);
    await read();
    if (r.ok && status === "sending") setDriving(true);
    if (r.ok && status !== "sending") setDriving(false);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onDone} className="text-[13px] text-[color:var(--color-muted)] hover:text-[color:var(--color-ink)]">
          Back to Send
        </button>
        <div className="flex gap-2">
          {totals?.status === "sending" ? (
            <Button type="button" disabled={busy} onClick={() => void change("paused")}>
              Pause
            </Button>
          ) : null}
          {totals?.status === "paused" ? (
            <Button type="button" disabled={busy} onClick={() => void change("sending")}>
              Resume
            </Button>
          ) : null}
          {totals && (totals.status === "sending" || totals.status === "paused") ? (
            <Button type="button" disabled={busy} onClick={() => window.confirm("Stop this campaign for good? The addresses not sent yet get nothing.") && void change("cancelled")}>
              Stop
            </Button>
          ) : null}
        </div>
      </div>

      <section className="rounded-2xl border p-6" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }} aria-live="polite">
        <p className="text-[13px] text-[color:var(--color-muted)]">{totals ? `${totals.audienceLabel}, from ${totals.subject}` : "Loading…"}</p>
        <h2 className="mt-1 text-[22px] font-medium text-[color:var(--color-ink)]">{totals?.name ?? ""}</h2>
        <div className="mt-5 flex items-end justify-between gap-3">
          <p className="text-[32px] leading-none font-medium text-[color:var(--color-ink)] tabular-nums">
            {whole(done)} <span className="text-[15px] font-normal text-[color:var(--color-muted)]">of {whole(totals?.recipients ?? 0)} sent</span>
          </p>
          <p className="font-mono text-[13px] text-[color:var(--color-ink)] tabular-nums">{pct}%</p>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-[color:var(--color-chart-track)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Sent">
          <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${pct}%`, background: "var(--color-series-1)" }} />
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            ["Sent", totals?.sent ?? 0],
            ["Not sent", totals?.failed ?? 0],
            ["Left", (totals?.queued ?? 0) + (totals?.sending ?? 0)],
            ["Left out before", totals?.excluded ?? 0],
          ].map(([l, n]) => (
            <div key={l as string}>
              <dt className="text-[12px] text-[color:var(--color-muted)]">{l}</dt>
              <dd className="mt-1 text-[18px] text-[color:var(--color-ink)] tabular-nums">{whole(n as number)}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-[12px] text-[color:var(--color-muted)]">{note ?? (totals?.status === "sending" ? "Sending in batches of 100. Keep this page open while it sends. Closed, the send waits; open the campaign again and it carries on from where it was." : "")}</p>
      </section>

      {totals && totals.sent > 0 ? (
        <section className="rounded-2xl border p-6" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
          <h3 className="mb-4 text-[15px] font-medium text-[color:var(--color-ink)]">How it went</h3>
          <CampaignFunnel campaign={totals} />
          <p className="mt-4 text-[12px] text-[color:var(--color-muted-soft)]">* Opens are approximate. Apple Mail opens every image for privacy, and other apps block images.</p>
        </section>
      ) : null}
    </div>
  );
}
