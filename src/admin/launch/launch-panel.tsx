"use client";

import { useState } from "react";

import { saveLaunchAction } from "@/app/(app)/admin/launch/actions";
import { timeLeft } from "@/lib/launch/countdown";
import { fromLocalInput, toLocalInput } from "@/lib/launch/moment";
import type { AdminLaunch } from "@/lib/launch/store";
import { LAUNCH_PRODUCTS, launchCopy, type LaunchProduct } from "@/site/content/launch";
import { Countdown } from "@/site/launch/countdown";
import { useNow } from "@/site/launch/use-now";
import { MetricLabel } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { InviteLockCard } from "../custom/invite-lock-card";
import { Button, fieldClass, fieldStyle, Label, Toggle } from "../controls";
import { definitionOf } from "../metrics/registry";
import { useAction } from "../use-action";
import { useAdminData } from "../use-admin-data";

const textButton = "text-[12px] text-[color:var(--color-muted)] underline-offset-2 hover:text-[color:var(--color-ink)] hover:underline";

/**
 * One product's countdown: what it is for, a small preview of what
 * visitors see, the moment, the show switch and Save. A moment in the past
 * saves only after a confirm, since the page then says the product is here.
 */
function LaunchCard({ product, saved, reload }: { product: LaunchProduct; saved: AdminLaunch[LaunchProduct]; reload: () => void }) {
  const copy = launchCopy[product];
  const savedMs = Date.parse(saved.at);
  const [draft, setDraft] = useState(savedMs);
  const [show, setShow] = useState(saved.show);
  const [confirming, setConfirming] = useState(false);
  const { run, pending, message, clear } = useAction(reload);
  const now = useNow();

  const dirty = draft !== savedMs || show !== saved.show;
  const past = now !== null && draft <= now;
  const id = `launch-${product}`;

  const move = (ms: number) => {
    setDraft(ms);
    setConfirming(false);
    clear();
  };
  const save = (confirmPast: boolean) => {
    if (past && !confirmPast) return setConfirming(true);
    setConfirming(false);
    run(() => saveLaunchAction(product, { at: new Date(draft).toISOString(), show, confirmPast }));
  };
  const line = pending ? "Saving" : (message ?? (dirty || !saved.saved ? "Not saved yet" : ""));
  const left = now === null ? null : timeLeft(draft, now);

  return (
    <section id={`section-launch-${product}`} className="admin-anchor rounded-2xl border p-5" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <div className="flex items-baseline gap-2.5">
        <h3 className="text-[15px] font-medium text-[color:var(--color-ink)]">
          <MetricLabel label={copy.name} def={definitionOf(`launch.section-launch-${product}`)} />
        </h3>
        <a href={copy.path} target="_blank" rel="noreferrer" className={textButton}>
          coere.ai{copy.path}
        </a>
      </div>

      {/* What a visitor sees, small: the page's title and its countdown, drawn by the page's own component, on the panel's dark ground. */}
      <div className="mt-4 rounded-xl border px-4 py-6 text-center text-[color:var(--color-ink)]" style={{ borderColor: "var(--color-border)", background: "var(--color-canvas)" }} aria-label="Preview">
        <p className="text-[15px] font-medium tracking-[-0.02em]">{left?.done ? copy.here : copy.title}</p>
        {show && !left?.done ? (
          <div className="mt-3">
            <Countdown left={left} size="sm" />
          </div>
        ) : null}
      </div>

      <div className="mt-4">
        <Label htmlFor={`${id}-at`}>Launch moment</Label>
        <input
          id={`${id}-at`}
          type="datetime-local"
          step={60}
          value={toLocalInput(draft)}
          onChange={(e) => {
            const ms = fromLocalInput(e.target.value);
            if (ms !== null) move(ms);
          }}
          className={`${fieldClass} max-w-[260px] tabular-nums`}
          style={fieldStyle}
        />
      </div>

      <div className="mt-4 flex items-center gap-3">
        <Toggle
          id={`${id}-show`}
          on={show}
          onChange={(v) => {
            setShow(v);
            setConfirming(false);
            clear();
          }}
        />
        <label htmlFor={`${id}-show`} className="text-[12.5px] text-[color:var(--color-ink)]">
          Show the countdown
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {confirming ? (
          <>
            <p className="w-full text-[12px] text-[color:var(--color-ink)]">
              This moment has passed, so {copy.path} will say {copy.name} is here.
            </p>
            <Button type="button" strong disabled={pending} onClick={() => save(true)}>
              Save anyway
            </Button>
            <Button type="button" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Button type="button" strong disabled={pending || !dirty} onClick={() => save(false)}>
              Save
            </Button>
            <p role="status" aria-live="polite" className="text-[12px] text-[color:var(--color-muted)]">
              {line}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

/**
 * The launch countdowns on /install and /try-teams, and the invite only
 * switch under them. Each countdown saves on its own,
 * and the pages show a saved change at once. It does not refresh by itself,
 * so a moment being edited is never replaced under the operator's hands.
 */
export function LaunchPanel() {
  const { data, error, reload } = useAdminData<AdminLaunch>("/api/admin/launch", { poll: false });
  return (
    <AdminPanel title="Launch countdown" ready={!!data} error={error} reload={reload}>
      {data ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {LAUNCH_PRODUCTS.map((product) => (
            <LaunchCard key={product} product={product} saved={data[product]} reload={reload} />
          ))}
        </div>
      ) : null}
      {/* Who may make an account at launch: the same switch as on Custom. */}
      <section aria-label="Sign up">
        <h3 className="mb-3 text-[15px] font-medium text-[color:var(--color-ink)]">Sign up</h3>
        <InviteLockCard />
      </section>
    </AdminPanel>
  );
}
