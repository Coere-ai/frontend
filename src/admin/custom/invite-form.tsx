"use client";

import { useState, useTransition } from "react";

import { createInvite, type InviteMade } from "@/app/(app)/admin/custom/actions";
import { Select } from "@/components/ui/select";
import { localeLabels, locales } from "@/site/i18n/locales";

import { Button, Card, fieldClass, fieldStyle, Label, Status } from "../controls";

const muted = "text-[12px] text-[color:var(--color-muted)]";

const PLANS = [
  { value: "premium", label: "Coere Premium" },
  { value: "ultra", label: "Coere Ultra" },
];
const LANGUAGES = locales.map((l) => ({ value: l, label: localeLabels[l] }));
const DURATIONS = [
  { value: "forever", label: "For good" },
  { value: "months", label: "A number of months" },
  { value: "until", label: "Until a date" },
];

/**
 * New invite: only the name shows, and More options folds out the rest
 * (note, company, plan, length, ceiling, link days, uses, admin note and
 * language), each with its default. The full link shows once after it is
 * made, with Copy; the list can copy it again later.
 */
export function InviteForm({ onMade, disabled }: { onMade: () => void; disabled: boolean }) {
  const [duration, setDuration] = useState("forever");
  const [more, setMore] = useState(false);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<InviteMade | null>(null);
  const [copied, setCopied] = useState(false);

  return (
    <Card title="New invite">
      <form
        className="grid gap-4"
        // A field folded away that the browser refuses (an empty last free day) opens the options, so the refusal can show.
        onInvalidCapture={() => setMore(true)}
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const el = e.currentTarget;
          start(async () => {
            const r = await createInvite(form).catch((): InviteMade => ({ ok: false, error: "That did not reach the server. Try again." }));
            setResult(r);
            setCopied(false);
            if (r.ok) {
              el.reset();
              setDuration("forever");
              setMore(false);
              onMade();
            }
          });
        }}
      >
        <div className="max-w-md">
          <Label htmlFor="inv-name">Name</Label>
          <input id="inv-name" name="name" required maxLength={60} autoComplete="off" className={fieldClass} style={fieldStyle} />
        </div>
        <div>
          <button
            type="button"
            aria-expanded={more}
            aria-controls="inv-more"
            onClick={() => setMore((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md text-[13px] text-[color:var(--color-muted)] outline-none transition-colors hover:text-[color:var(--color-ink)] focus-visible:ring-2 focus-visible:ring-[color:var(--color-muted)]"
          >
            <svg aria-hidden width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" className={`transition-transform ${more ? "rotate-90" : ""}`}>
              <path d="M4.5 2.5 8 6l-3.5 3.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            More options
          </button>
        </div>
        {/* Folded away, not removed: the fields keep their defaults and still go with the form. */}
        <div id="inv-more" hidden={!more} className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <Label htmlFor="inv-note">Personal note, shown on their page</Label>
            <textarea id="inv-note" name="note" rows={3} maxLength={600} placeholder="Optional" className={`${fieldClass} resize-y`} style={fieldStyle} />
          </div>
          <div>
            <Label htmlFor="inv-company">Company or role</Label>
            <input id="inv-company" name="company" maxLength={80} autoComplete="off" placeholder="Optional" className={fieldClass} style={fieldStyle} />
          </div>
          <div>
            <Label htmlFor="inv-lang">Language of their page</Label>
            <Select tone="panel" id="inv-lang" name="lang" defaultValue="en" options={LANGUAGES} />
          </div>
          <div>
            <Label htmlFor="inv-plan">Plan</Label>
            <Select tone="panel" id="inv-plan" name="plan" defaultValue="premium" options={PLANS} />
          </div>
          <div>
            <Label htmlFor="inv-duration">How long it is free</Label>
            <Select tone="panel" id="inv-duration" name="duration" value={duration} onChange={setDuration} options={DURATIONS} />
            {duration === "forever" ? <p className={`${muted} mt-1`}>The plan stays free while the account lasts.</p> : null}
          </div>
          {duration === "months" ? (
            <div>
              <Label htmlFor="inv-months">Months, 1 to 36</Label>
              <input id="inv-months" name="months" type="number" min={1} max={36} defaultValue={3} required className={fieldClass} style={fieldStyle} />
            </div>
          ) : duration === "until" ? (
            <div>
              <Label htmlFor="inv-until">Last free day</Label>
              <input id="inv-until" name="until" type="date" required className={fieldClass} style={fieldStyle} />
            </div>
          ) : null}
          <div>
            <Label htmlFor="inv-ceiling">Monthly AI ceiling in dollars</Label>
            <input id="inv-ceiling" name="ceiling" inputMode="decimal" placeholder="The site's ceiling" className={fieldClass} style={fieldStyle} />
            <p className={`${muted} mt-1`}>Blank, or 10.01 to 100. It only raises the site&apos;s ceiling.</p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="inv-days">Link lasts, days</Label>
              <input id="inv-days" name="linkDays" type="number" min={1} max={365} defaultValue={30} className={fieldClass} style={fieldStyle} />
            </div>
            <div>
              <Label htmlFor="inv-uses">Uses</Label>
              <input id="inv-uses" name="maxUses" type="number" min={1} max={100} defaultValue={1} className={fieldClass} style={fieldStyle} />
            </div>
          </div>
          <div className="md:col-span-2">
            <Label htmlFor="inv-admin-note">Admin note, for this team only</Label>
            <textarea id="inv-admin-note" name="adminNote" rows={2} maxLength={600} placeholder="Optional" className={`${fieldClass} resize-y`} style={fieldStyle} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button strong disabled={pending || disabled}>
            {pending ? "Making the link" : "Make the link"}
          </Button>
          {result && !result.ok ? <Status text={result.error} /> : null}
        </div>
      </form>

      {result?.ok && result.link ? (
        <div className="mt-5 border-t pt-5" style={{ borderColor: "var(--color-rule-subtle)" }}>
          <Label htmlFor="inv-link">Their link</Label>
          <div className="flex flex-wrap gap-2" data-invite-link>
            <input id="inv-link" readOnly value={result.link} onFocus={(e) => e.currentTarget.select()} className={`${fieldClass} min-w-0 flex-1 font-mono`} style={fieldStyle} />
            <Button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(result.link ?? "").then(() => setCopied(true), () => setCopied(false));
              }}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <Status text={result.notice} />
        </div>
      ) : null}
    </Card>
  );
}
