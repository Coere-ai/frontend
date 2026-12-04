"use client";

import { clearOverrides, setDailyForAllPlans, setSpendCeiling } from "@/app/(app)/admin/limits/actions";
import { LIMIT_KINDS, type LimitKind } from "@/lib/admin/limit-input";
import { dollarField } from "@/lib/admin/money";
import type { LimitsPayload } from "@/lib/admin/types";
import { dollars, whole } from "@/lib/dashboard/format";
import { Table } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { Button, Card, fieldClass, fieldStyle, Label, Status } from "../controls";
import { useAction } from "../use-action";
import { useAdminData } from "../use-admin-data";

import { PlanLimitsCard } from "./plan-limits-card";

export const LIMIT_NAMES: Record<LimitKind, string> = {
  daily: "Daily limit",
  first_build: "First build allowance",
  monthly: "Monthly limit",
  lifetime: "Lifetime limit",
};

/**
 * The global spend limits. Every account follows its plan's limits unless
 * the operator gave it its own on its page under Users, which then wins.
 * Until an account's free first memory build has finished, the first build
 * allowance applies in place of the monthly and daily limits; after it, the
 * monthly limit counts only spend after the build. The daily limit is off
 * unless set. No limit is ever shown to the person.
 */
export function LimitsPanel() {
  const { data, error, reload } = useAdminData<LimitsPayload>("/api/admin/limits");
  return (
    <AdminPanel title="Limits" ready={!!data} error={error} reload={reload}>
      {data ? (
        <>
          <p className="max-w-[720px] text-[12.5px] text-[color:var(--color-ink)]">
            These limits apply to every account on a plan. An account&apos;s own value, set on its page under Users, overrides its plan&apos;s. Until an account&apos;s free first
            memory build has finished, the first build allowance applies in place of the monthly and daily limits. After it, the monthly limit applies, counting only spend after
            the build, per UTC month. The daily limit is off unless set here (blank is off), counted per UTC day. The lifetime limit always applies. People never see a limit:
            when one is reached, the extension shows its usual limit message and tries again each hour, and the dashboard says only that their AI use is paused.
          </p>
          <CeilingCard data={data} reload={reload} />
          <div className="grid gap-4 lg:grid-cols-2">
            <EveryPlanCard data={data} reload={reload} />
            <OverridesCard data={data} reload={reload} />
          </div>
          <div id="section-plan-limits" className="admin-anchor grid gap-4 lg:grid-cols-3">
            {data.plans.map((plan) => (
              <PlanLimitsCard key={plan.id} plan={plan} reload={reload} />
            ))}
          </div>
        </>
      ) : null}
    </AdminPanel>
  );
}

/**
 * The monthly spend ceiling every account has, whatever its plan or its own
 * limits. The database holds every AI call to it before the call goes out,
 * so no account can spend past it in a UTC month.
 */
function CeilingCard({ data, reload }: { data: LimitsPayload; reload: () => void }) {
  const { run, pending, message } = useAction(reload);
  const { ceiling } = data;
  return (
    <Card title="Monthly ceiling for every account">
      <form key={ceiling.micros} action={(fd) => run(() => setSpendCeiling(fd))} className="flex flex-wrap items-end gap-2">
        <div className="min-w-[160px] flex-1 sm:max-w-[320px]">
          <Label htmlFor="ceiling">$ a month, for every account</Label>
          <input id="ceiling" name="ceiling" inputMode="decimal" required defaultValue={dollarField(ceiling.micros)} className={fieldClass} style={fieldStyle} />
        </div>
        <Button strong disabled={pending}>
          Set the ceiling
        </Button>
      </form>
      {ceiling.enforced ? (
        <>
          <p className="mt-2 max-w-[720px] text-[12px] text-[color:var(--color-ink)]">
            No account can spend more than {dollars(ceiling.micros)} on AI in a UTC month, first build included, whatever its plan or its own limits. Every AI call holds its
            largest possible cost against this before it goes out, so the ceiling cannot be passed. After the first build the plan&apos;s monthly limit is held the same way when
            it is lower.
          </p>
          <p className="mt-1 text-[12px] text-[color:var(--color-muted)]">
            {ceiling.stored ? null : "The ceiling is not saved yet, so $10 applies. "}
            This month {whole(ceiling.reached)} {ceiling.reached === 1 ? "account has" : "accounts have"} reached it and {whole(ceiling.near)}{" "}
            {ceiling.near === 1 ? "is" : "are"} past 80% of it.
          </p>
        </>
      ) : (
        <p className="mt-2 max-w-[720px] text-[12px] text-[color:var(--color-ink)]">
          <strong>No ceiling holds AI calls yet.</strong> The ceiling turns on once migration 20261203200000_spend_cap has run. Until then accounts spend up to their plan&apos;s
          limits. A value saved now applies from then.
        </p>
      )}
      <Status text={message} />
    </Card>
  );
}

/** One daily limit for every plan at once, the global default. */
function EveryPlanCard({ data, reload }: { data: LimitsPayload; reload: () => void }) {
  const { run, pending, message } = useAction(reload);
  const values = [...new Set(data.plans.map((p) => p.dailyLimitMicros))];
  const shared = values.length === 1 ? (values[0] ?? null) : null;
  return (
    <Card title="Daily limit for everyone">
      <form key={String(shared)} action={(fd) => run(() => setDailyForAllPlans(fd))} className="flex items-end gap-2">
        <div className="flex-1">
          <Label htmlFor="daily-all">Every plan, $ a day, blank for off</Label>
          <input
            id="daily-all"
            name="daily"
            inputMode="decimal"
            defaultValue={dollarField(shared)}
            placeholder={values.length === 1 ? "Off" : "Plans differ"}
            className={fieldClass}
            style={fieldStyle}
          />
        </div>
        <Button strong disabled={pending}>
          Set on every plan
        </Button>
      </form>
      <p className="mt-2 text-[12px] text-[color:var(--color-ink)]">
        {whole(data.firstBuildsUsed)} of {whole(data.accounts)} accounts have finished their free first build, so the monthly limit (and a daily limit, when set) applies to them.{" "}
        {whole(data.overrides.daily)}{" "}
        {data.overrides.daily === 1 ? "account has" : "accounts have"} a daily limit of its own, which this does not change.
      </p>
      <Status text={message} />
    </Card>
  );
}

/** How many accounts override each limit, and a way to clear them all. */
function OverridesCard({ data, reload }: { data: LimitsPayload; reload: () => void }) {
  const { run, pending, message } = useAction(reload);
  const clear = (kind: LimitKind) => {
    const n = data.overrides[kind];
    const what = LIMIT_NAMES[kind].toLowerCase();
    if (window.confirm(`Clear the ${what} on ${n} ${n === 1 ? "account" : "accounts"}? Each then follows its plan's ${what}.`)) run(() => clearOverrides(kind, true));
  };
  return (
    <Card title="Accounts with their own limits">
      <Table
        head={["Limit", "Accounts", ""]}
        empty="No limits."
        rows={LIMIT_KINDS.map((kind) => [
          LIMIT_NAMES[kind],
          whole(data.overrides[kind]),
          <Button key="clear" type="button" disabled={pending || data.overrides[kind] === 0} onClick={() => clear(kind)}>
            Clear all
          </Button>,
        ])}
      />
      <Status text={message} />
    </Card>
  );
}
