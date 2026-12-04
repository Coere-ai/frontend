"use client";

import { setDeveloper } from "@/app/(app)/admin/users/actions";
import type { AdminResult } from "@/lib/admin/action";

import { Card, Toggle } from "../controls";
import { definitionOf } from "../metrics/registry";

/**
 * Developer account, under More actions on an account's page (docs/admin.md
 * 15): one switch, asked once with a plain confirm. A developer account sees
 * the extension's developer views; every other account never does. Before
 * the dev round's migration there is no flag to set, and the card says so.
 */
export function DeveloperCard({ userId, name, developer, pending, run }: { userId: string; name: string; developer: boolean | null; pending: boolean; run: (fn: () => Promise<AdminResult>) => void }) {
  const ready = developer !== null;
  const on = developer === true;
  const flip = (next: boolean) => {
    const ask = next
      ? `Make ${name} a developer account? It will see API cost, speed and the other developer views.`
      : `Make ${name} an ordinary account? The developer views go away.`;
    if (window.confirm(ask)) run(() => setDeveloper(userId, next));
  };
  return (
    <Card title="Developer account" def={definitionOf("users.developer-account")}>
      <div className="flex items-center justify-between gap-3">
        <span id="developer-label" className="text-[13px] text-[color:var(--color-ink)]">
          Show developer views
        </span>
        <Toggle id="developer-switch" labelledBy="developer-label" on={on} disabled={!ready || pending} onChange={flip} />
      </div>
      <p className="mt-3 text-[13px] text-[color:var(--color-muted)]">
        {ready ? (on ? "API cost, speed and run details show in the extension." : "Ordinary account. No developer views.") : "Run the dev round's SQL (file 16) to turn this on."}
      </p>
    </Card>
  );
}
