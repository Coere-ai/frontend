"use client";

import { useEffect, useState } from "react";

import { restoreReferral, voidReferral } from "@/app/(app)/admin/growth/actions";
import type { ReferralsPage } from "@/lib/admin/growth";
import { BLOCK_REASON_LABEL, REFERRAL_STATUS_LABEL, REFERRAL_STATUSES, type ReferralRow } from "@/lib/admin/growth-rows";
import { day } from "@/lib/dashboard/format";
import { Section, Segmented, Table } from "@/stats/panel/ui";

import { Button, Card, fieldClass, fieldStyle, Label, Status } from "../controls";
import { useAction } from "../use-action";
import { useAdminData } from "../use-admin-data";

const FILTERS = [{ value: "", label: "All" }, ...REFERRAL_STATUSES.map((s) => ({ value: s, label: REFERRAL_STATUS_LABEL[s] }))];
const quiet = "block text-[12px] text-[color:var(--color-muted)]";
const linkButton = "text-[12px] text-[color:var(--color-ink)] underline decoration-[color:var(--color-muted-soft)] underline-offset-[3px] hover:decoration-[color:var(--color-ink)] disabled:opacity-50";

function who(id: string | null, name: string | null) {
  if (!id) return <span className={quiet}>A deleted account</span>;
  return (
    <a href={`/admin/users/${id}`} className={linkButton}>
      {name ?? "An account"}
    </a>
  );
}

/**
 * The referral review (docs/accounts.md 17): every referral, newest first,
 * 50 a page, with a status filter. Void asks for a short note and takes
 * back any credit paid; Restore puts a voided referral back, or lets a
 * blocked one through.
 */
export function ReferralsReview({ refresh = 0 }: { refresh?: number }) {
  const [status, setStatus] = useState("");
  const [before, setBefore] = useState<number[]>([]);
  const cursor = before.at(-1) ?? null;
  const url = `/api/admin/growth/referrals?status=${status}${cursor ? `&before=${cursor}` : ""}`;
  const { data, error, reload } = useAdminData<ReferralsPage>(url);
  const action = useAction(reload);
  // The page's refresh button reloads this list too.
  useEffect(() => {
    if (refresh > 0) reload();
  }, [refresh, reload]);
  const [voiding, setVoiding] = useState<ReferralRow | null>(null);

  const rows = (data?.rows ?? []).map((r) => [
    <span key="at" className="whitespace-nowrap">
      {day(r.createdAt)}
    </span>,
    who(r.referrerId, r.referrerUsername),
    who(r.referredId, r.referredUsername),
    <span key="status" className="whitespace-nowrap">
      {REFERRAL_STATUS_LABEL[r.status] ?? r.status}
      {r.blockReason ? <span className={quiet}>{BLOCK_REASON_LABEL[r.blockReason] ?? r.blockReason}</span> : null}
      {r.voidNote ? <span className={quiet}>{r.voidNote}</span> : null}
    </span>,
    <span key="q" className="whitespace-nowrap">
      {r.rewardedAt ? `Paid ${day(r.rewardedAt)}` : r.qualifiedAt ? `Qualified ${day(r.qualifiedAt)}` : ""}
    </span>,
    <span key="actions" className="flex justify-end gap-3">
      {r.status !== "voided" ? (
        <button type="button" className={linkButton} disabled={action.pending} onClick={() => setVoiding(r)}>
          Void
        </button>
      ) : null}
      {r.status === "voided" || r.status === "blocked" ? (
        <button type="button" className={linkButton} disabled={action.pending} onClick={() => action.run(() => restoreReferral(r.id))}>
          Restore
        </button>
      ) : null}
    </span>,
  ]);

  return (
    <Section
      title="Referrals"
      control={
        <Segmented
          value={status}
          onChange={(v) => {
            setStatus(v);
            setBefore([]);
          }}
          options={FILTERS}
        />
      }
    >
      {error ? <p className="mb-3 text-[13px] text-[color:var(--color-ink)]">{error}</p> : null}
      {data?.needsMigration ? (
        <p role="note" className="text-[13px] text-[color:var(--color-ink)]">
          Run migration 14 to see referrals.
        </p>
      ) : (
        <Table head={["Signed up", "Referrer", "Friend", "Status", "Credit", ""]} rows={rows} empty={data ? "No referrals yet." : "Loading…"} />
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {before.length > 0 ? (
          <Button type="button" onClick={() => setBefore((b) => b.slice(0, -1))}>
            Newer
          </Button>
        ) : null}
        {data?.next ? (
          <Button type="button" onClick={() => setBefore((b) => [...b, data.next as number])}>
            Older
          </Button>
        ) : null}
        <Status text={voiding ? null : action.message} />
      </div>

      {voiding ? (
        <div className="mt-4">
          <Card title="Void this referral">
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const id = voiding.id;
                setVoiding(null);
                action.run(() => voidReferral(id, form));
              }}
            >
              <div className="min-w-[16rem] flex-1">
                <Label htmlFor="void-note">Why, in a few words</Label>
                <input id="void-note" name="note" maxLength={200} autoComplete="off" className={fieldClass} style={fieldStyle} />
              </div>
              <Button strong>Void</Button>
              <Button type="button" onClick={() => setVoiding(null)}>
                Close
              </Button>
            </form>
            <p className="mt-3 text-[12px] text-[color:var(--color-muted)]">A paid referral&apos;s $5 is taken back from the referrer&apos;s credit. Restore pays it again.</p>
          </Card>
        </div>
      ) : null}
    </Section>
  );
}
