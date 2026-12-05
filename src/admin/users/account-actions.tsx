"use client";

import { revokeAllDevices, setLimits, setPassword, setPlan, setStatus, setUsername } from "@/app/(app)/admin/users/actions";
import { Select } from "@/components/ui/select";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/identity";
import { dollarField } from "@/lib/admin/money";
import { fieldName, LIMIT_KINDS, type LimitKind } from "@/lib/admin/limit-input";
import type { PlanRow, UserDetailPayload } from "@/lib/admin/types";
import { dollars } from "@/lib/dashboard/format";
import { Disclosure } from "@/stats/panel/parts";

import { Button, Card, fieldClass, fieldStyle, Label, Status } from "../controls";
import { definitionOf } from "../metrics/registry";
import { useAction } from "../use-action";

import { DeleteAccountCard } from "./delete-account";
import { DeveloperCard } from "./developer-card";
import { FullResetCard } from "./full-reset";
import { MemoryResetCard } from "./memory-reset";
import { SpendCard } from "./spend-card";

const LABELS: Record<LimitKind, string> = { daily: "Daily, $", first_build: "First build, $", monthly: "Monthly, $", lifetime: "Lifetime, $" };

/** The account's own value for a limit, and the plan's, which applies while the account's is blank. */
function limitsOf(user: UserDetailPayload["user"], plan: PlanRow | undefined): Record<LimitKind, { own: number | null; plan: number | null | undefined }> {
  return {
    daily: { own: user.dailyLimitMicros, plan: plan?.dailyLimitMicros },
    first_build: { own: user.firstBuildLimitMicros, plan: plan?.firstBuildLimitMicros },
    monthly: { own: user.monthlyLimitMicros, plan: plan?.monthlyLimitMicros },
    lifetime: { own: user.lifetimeLimitMicros, plan: plan?.lifetimeLimitMicros },
  };
}

/** What a blank field means: the plan's value, "off" for a daily limit the plan does not set, "none" for a lifetime limit. */
function planPlaceholder(kind: LimitKind, fromPlan: number | null | undefined): string {
  if (fromPlan === undefined) return "Plan's";
  if (fromPlan === null) return kind === "daily" ? "Off (plan)" : "None (plan)";
  return `${dollarField(fromPlan)} (plan)`;
}

/**
 * What the operator changes on one account. The limits show the plan's
 * own as placeholders, so a blank field says what applies, and the
 * spend sits beside them. The person never sees any of the limits; only
 * the admin panel shows them.
 */
export function AccountActions({ data, reload }: { data: UserDetailPayload; reload: () => void }) {
  const { user, plans } = data;
  const { run, pending, message } = useAction(reload);
  const plan = plans.find((p) => p.id === user.plan);
  const limits = limitsOf(user, plan);
  const suspended = user.status === "suspended";

  return (
    <div className="space-y-4">
      {/* The plan and the dollar limits are what the operator changes most; the rest waits under More actions. */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Plan">
          <form action={(fd) => run(() => setPlan(user.id, fd))} className="flex items-end gap-2">
            <div className="flex-1">
              <label htmlFor="plan" className="sr-only">
                Plan
              </label>
              <Select tone="panel" id="plan" name="plan" defaultValue={user.plan} options={plans.map((p) => ({ value: p.id, label: `${p.name} (${dollars(p.monthlyLimitMicros)} a month)` }))} />
            </div>
            <Button strong disabled={pending}>
              Save
            </Button>
          </form>
        </Card>
        <Card title="Dollar limits" def={definitionOf("users.dollar-limits")}>
          <form action={(fd) => run(() => setLimits(user.id, fd))} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {LIMIT_KINDS.map((kind) => {
                const { own, plan: fromPlan } = limits[kind];
                return (
                  <div key={kind}>
                    <Label htmlFor={`limit-${kind}`}>{LABELS[kind]}</Label>
                    <input
                      id={`limit-${kind}`}
                      name={fieldName(kind)}
                      inputMode="decimal"
                      defaultValue={dollarField(own)}
                      placeholder={planPlaceholder(kind, fromPlan)}
                      className={fieldClass}
                      style={fieldStyle}
                    />
                  </div>
                );
              })}
            </div>
            <p className="text-[12px] text-[color:var(--color-muted)]">
              Spent {dollars(user.monthCostMicros)} this month, {dollars(user.lifetimeCostMicros)} in all.
            </p>
            <Button strong disabled={pending}>
              Save limits
            </Button>
          </form>
        </Card>
      </div>
      <Disclosure summary="More actions">
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Card title="Access">
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={pending} onClick={() => run(() => setStatus(user.id, suspended ? "active" : "suspended"))}>
                {suspended ? "Restore the account" : "Suspend the account"}
              </Button>
              <Button
                type="button"
                disabled={pending || user.devices === 0}
                onClick={() => {
                  if (window.confirm("Revoke every device on this account? Each one has to connect again.")) run(() => revokeAllDevices(user.id));
                }}
              >
                Revoke every device
              </Button>
            </div>
            <p className="mt-3 text-[13px] text-[color:var(--color-muted)]">
              {suspended ? "Every request from this account is refused." : `${user.devices} live ${user.devices === 1 ? "device" : "devices"}.`}
            </p>
          </Card>
          <Card title="Set a new password" def={definitionOf("users.set-a-new-password")}>
            <form
              action={(fd) => {
                if (window.confirm(`Set a new password for ${user.username ?? "this account"}? Their old one stops working.`)) run(() => setPassword(user.id, fd));
              }}
              className="flex items-end gap-2"
            >
              <div className="flex-1">
                <Label htmlFor="new-password">New password</Label>
                <input id="new-password" name="password" type="text" autoComplete="off" spellCheck={false} minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} placeholder={`At least ${PASSWORD_MIN} characters`} className={fieldClass} style={fieldStyle} />
              </div>
              <Button strong disabled={pending}>
                Set password
              </Button>
            </form>
          </Card>
          <Card title="Set the username">
            <form
              action={(fd) => {
                if (window.confirm(`Set the username of ${user.username ?? "this account"}? The old one stops working for sign in.`)) run(() => setUsername(user.id, fd));
              }}
              className="flex items-end gap-2"
            >
              <div className="flex-1">
                <Label htmlFor="new-username">Username</Label>
                <input id="new-username" name="username" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={24} defaultValue={user.username ?? ""} placeholder="3 to 24 letters, numbers or underscores" className={fieldClass} style={fieldStyle} />
              </div>
              <Button strong disabled={pending}>
                Set username
              </Button>
            </form>
            {user.username ? null : <p className="mt-3 text-[12px] text-[color:var(--color-ink)]">No username yet, so it cannot sign in.</p>}
          </Card>
          <DeveloperCard userId={user.id} name={user.username ?? "this account"} developer={user.developer} pending={pending} run={run} />
          <SpendCard data={data} pending={pending} run={run} />
          <MemoryResetCard data={data} pending={pending} run={run} />
          <FullResetCard data={data} pending={pending} run={run} />
          <DeleteAccountCard userId={user.id} />
        </div>
      </Disclosure>
      <Status text={message} />
    </div>
  );
}
