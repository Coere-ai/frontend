"use client";

import Link from "next/link";
import { useState } from "react";

import { ACCOUNT_SORTS, modelName, sortAccounts, type AccountSort, type AccountUsage, type ModelUsage, type TokenCounts } from "@/lib/admin/cost";
import { limitsInForce, paused } from "@/lib/admin/limits-in-force";
import { compact, dollars, whole } from "@/lib/dashboard/format";
import { StatusDot, useShowMore } from "@/stats/panel/parts";
import { Section, Segmented, Table } from "@/stats/panel/ui";

/** The token and money columns both tables share, in the order of their heads. */
const countCells = (c: TokenCounts) => [whole(c.requests), compact(c.inputTokens), compact(c.outputTokens), compact(c.cacheWriteTokens), compact(c.cacheReadTokens), dollars(c.costMicros)];

/** Each model's requests, the four token counts and cost over the range, then every model together. */
export function ModelTable({ title, models, total }: { title: string; models: ModelUsage[]; total: TokenCounts }) {
  const rows: React.ReactNode[][] = models.map((m) => [modelName(m.model), ...countCells(m)]);
  if (rows.length) rows.push([<strong key="t">Total</strong>, ...countCells(total).map((v, i) => <strong key={i}>{v}</strong>)]);
  return (
    <Section title={title}>
      <div className="overflow-x-auto whitespace-nowrap">
        <Table head={["Model", "Requests", "Input", "Output", "Cache write", "Cache read", "Cost"]} rows={rows} empty="No AI use in this range." />
      </div>
    </Section>
  );
}

/**
 * The account's nearest limit as one figure, the share of it spent, with
 * every limit in force and its spend on hover: the first build allowance
 * while it runs, else the month (and the day when set). A paused account
 * reads Paused.
 */
function limitsCell(a: AccountUsage) {
  const lines = limitsInForce(a.spend);
  const label = lines.map((l) => `${l.label}: ${dollars(l.spentMicros)} of ${dollars(l.limitMicros)}`).join(", ");
  const nearest = Math.max(0, ...lines.map((l) => (l.limitMicros > 0 ? l.spentMicros / l.limitMicros : 0)));
  return (
    <span key="limits" title={label}>
      {paused(a.spend) ? <StatusDot tone="negative">Paused</StatusDot> : lines.length ? `${Math.min(100, Math.round(nearest * 100))}%` : ""}
    </span>
  );
}

/** The range's heaviest accounts, sorted by cost, tokens or requests. */
export function AccountTable({ title, accounts }: { title: string; accounts: AccountUsage[] }) {
  const [sort, setSort] = useState<AccountSort>("cost");
  const { shown, more } = useShowMore(sortAccounts(accounts, sort), 10);
  return (
    <Section title={title} control={<Segmented value={sort} onChange={(v) => setSort(v as AccountSort)} options={ACCOUNT_SORTS.map((s) => ({ ...s }))} />}>
      <div className="overflow-x-auto whitespace-nowrap">
        <Table
          head={["Account", "Requests", "Tokens", "Cost", "Of limit"]}
          empty="No account used AI in this range."
          rows={shown.map((a) => [
            <Link key="a" href={`/admin/users/${a.id}`} className="underline-offset-2 hover:underline">
              {a.username ?? "No username"}
            </Link>,
            whole(a.requests),
            compact(a.tokens),
            dollars(a.costMicros),
            limitsCell(a),
          ])}
        />
      </div>
      {more}
    </Section>
  );
}
