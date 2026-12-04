"use client";

import { useState } from "react";

import { savePlanLimits } from "@/app/(app)/admin/limits/actions";
import { fieldName, LIMIT_KINDS, type LimitKind } from "@/lib/admin/limit-input";
import { dollarField } from "@/lib/admin/money";
import type { PlanRow } from "@/lib/admin/types";

import { Section } from "@/stats/panel/ui";

import { Button, fieldClass, fieldStyle, Status } from "../controls";
import { definitionOf } from "../metrics/registry";
import { useAction } from "../use-action";

const FIELD_LABELS: Record<LimitKind, string> = { daily: "Daily, $", first_build: "First build, $", monthly: "Monthly, $", lifetime: "Lifetime, $" };

const saved = (plan: PlanRow): Record<LimitKind, number | null> => ({
  daily: plan.dailyLimitMicros,
  first_build: plan.firstBuildLimitMicros,
  monthly: plan.monthlyLimitMicros,
  lifetime: plan.lifetimeLimitMicros,
});

const COLUMNS: Record<LimitKind, string> = { daily: "Daily", first_build: "First build", monthly: "Monthly", lifetime: "Lifetime" };
const GRID = "grid min-w-[640px] grid-cols-[minmax(7rem,1fr)_repeat(4,minmax(0,8.5rem))_5.5rem] items-center gap-3";

/**
 * Every plan's four limits in one table, a plan a row, in dollars and
 * cents. The daily limit may be blank, meaning off, and the lifetime limit
 * blank, meaning none; the first build and monthly limits must be amounts.
 */
export function PlanLimitsTable({ plans, reload }: { plans: PlanRow[]; reload: () => void }) {
  return (
    <Section title="Plan limits" id="section-plan-limits" def={definitionOf("limits.section-plan-limits")}>
      <div className="overflow-x-auto rounded-xl border" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
        <div className={`${GRID} px-4 py-2.5 text-[12px] text-[color:var(--color-muted)]`} aria-hidden>
          <span>Plan</span>
          {LIMIT_KINDS.map((k) => (
            <span key={k}>{`${COLUMNS[k]}, $`}</span>
          ))}
          <span />
        </div>
        {plans.map((plan) => (
          <PlanRowForm key={plan.id} plan={plan} reload={reload} />
        ))}
      </div>
    </Section>
  );
}

/**
 * One plan's row. Save lights up once something is typed, and the form
 * starts again from the saved values after each save, so what it shows is
 * what applies.
 */
function PlanRowForm({ plan, reload }: { plan: PlanRow; reload: () => void }) {
  const { run, pending, message } = useAction(reload);
  const [dirty, setDirty] = useState(false);
  const values = saved(plan);
  const key = LIMIT_KINDS.map((k) => values[k]).join(":");

  const save = (fd: FormData) =>
    run(async () => {
      const result = await savePlanLimits(plan.id, fd);
      if (result.ok) setDirty(false);
      return result;
    });

  return (
    <div className="border-t px-4 py-3" style={{ borderColor: "var(--color-rule-subtle)" }}>
      <form key={key} action={save} onChange={() => setDirty(true)} className={GRID} aria-label={`${plan.name} plan`}>
        <span className="text-[13px] text-[color:var(--color-ink)]">{plan.name}</span>
        {LIMIT_KINDS.map((kind) => (
          <input
            key={kind}
            id={`${plan.id}-${kind}`}
            aria-label={`${plan.name} plan, ${FIELD_LABELS[kind]}`}
            name={fieldName(kind)}
            inputMode="decimal"
            required={kind === "first_build" || kind === "monthly"}
            defaultValue={dollarField(values[kind])}
            placeholder={kind === "lifetime" ? "None" : kind === "daily" ? "Off" : undefined}
            className={`${fieldClass} tabular-nums`}
            style={fieldStyle}
          />
        ))}
        <span className="text-right">
          <Button strong disabled={pending || !dirty}>
            {pending ? "Saving" : "Save"}
          </Button>
        </span>
      </form>
      <Status text={message} />
    </div>
  );
}
