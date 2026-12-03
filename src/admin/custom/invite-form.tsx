"use client";

import { useState, useTransition } from "react";

import { createInvite, type InviteMade } from "@/app/(app)/admin/custom/actions";
import { localeLabels, locales } from "@/site/i18n/locales";

import { Button, Card, fieldClass, fieldStyle, Label, Status } from "../controls";

const muted = "text-[12px] text-[color:var(--color-muted)]";

/**
 * New invite: who it is for and what they get. The full link shows once
 * after it is made, with Copy; the list can copy it again later.
 */
export function InviteForm({ onMade, disabled }: { onMade: () => void; disabled: boolean }) {
  const [duration, setDuration] = useState("forever");
  const [pending, start] = useTransition();
  const [result, setResult] = useState<InviteMade | null>(null);
  const [copied, setCopied] = useState(false);

  return (
    <Card title="New invite">
      <form
        className="grid gap-4 md:grid-cols-2"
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
              onMade();
            }
          });
        }}
      >
        <div>
          <Label htmlFor="inv-name">Name</Label>
          <input id="inv-name" name="name" required maxLength={60} autoComplete="off" className={fieldClass} style={fieldStyle} />
        </div>
        <div>
          <Label htmlFor="inv-company">Company or role</Label>
          <input id="inv-company" name="company" maxLength={80} autoComplete="off" placeholder="Optional" className={fieldClass} style={fieldStyle} />
        </div>
        <div className="md:col-span-2">
          <Label htmlFor="inv-note">Personal note, shown on their page</Label>
          <textarea id="inv-note" name="note" rows={3} maxLength={600} placeholder="Optional" className={`${fieldClass} resize-y`} style={fieldStyle} />
        </div>
        <div>
          <Label htmlFor="inv-plan">Plan</Label>
          <select id="inv-plan" name="plan" defaultValue="premium" className={fieldClass} style={fieldStyle}>
            <option value="premium">Coere Premium</option>
            <option value="plus">Plus</option>
          </select>
        </div>
        <div>
          <Label htmlFor="inv-lang">Language of their page</Label>
          <select id="inv-lang" name="lang" defaultValue="en" className={fieldClass} style={fieldStyle}>
            {locales.map((l) => (
              <option key={l} value={l}>
                {localeLabels[l]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="inv-duration">How long it is free</Label>
          <select id="inv-duration" name="duration" value={duration} onChange={(e) => setDuration(e.target.value)} className={fieldClass} style={fieldStyle}>
            <option value="forever">For good</option>
            <option value="months">A number of months</option>
            <option value="until">Until a date</option>
          </select>
        </div>
        <div>
          {duration === "months" ? (
            <>
              <Label htmlFor="inv-months">Months, 1 to 36</Label>
              <input id="inv-months" name="months" type="number" min={1} max={36} defaultValue={3} required className={fieldClass} style={fieldStyle} />
            </>
          ) : duration === "until" ? (
            <>
              <Label htmlFor="inv-until">Last free day</Label>
              <input id="inv-until" name="until" type="date" required className={fieldClass} style={fieldStyle} />
            </>
          ) : (
            <p className={`${muted} md:pt-7`}>The plan stays free while the account lasts.</p>
          )}
        </div>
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
        <div className="flex flex-wrap items-center gap-3 md:col-span-2">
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
