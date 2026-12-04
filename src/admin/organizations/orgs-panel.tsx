"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import type { OrgsPayload } from "@/lib/admin/types";
import { compact, dollars, whole } from "@/lib/dashboard/format";
import { Disclosure } from "@/stats/panel/parts";
import { Kpi, Section, Table } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { useAdminData } from "../use-admin-data";

import { CreateOrg } from "./create-org";

/** Every organization in five columns, and the form that makes one one click away. A row opens it, with its memories, chats and date. */
export function OrgsPanel() {
  const router = useRouter();
  const { data, error, reload } = useAdminData<OrgsPayload>("/api/admin/organizations");
  const rows = data?.rows ?? [];

  return (
    <AdminPanel title="Organizations" ready={!!data} error={error} reload={reload}>
      {data ? (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Organizations" value={whole(rows.length)} />
            <Kpi label="Members" value={whole(rows.reduce((s, r) => s + r.members, 0))} />
            <Kpi label="Tokens saved" value={compact(rows.reduce((s, r) => s + r.tokensSaved, 0))} />
            <Kpi label="AI cost" value={dollars(rows.reduce((s, r) => s + r.costMicros, 0))} />
          </section>
          <Section title="Every organization">
            <div className="overflow-x-auto whitespace-nowrap">
              <Table
                left={2}
                head={["Name", "Plan", "Members", "Tokens saved", "Cost"]}
                empty="No organization yet."
                onRowClick={(i) => {
                  const r = rows[i];
                  if (r) router.push(`/admin/organizations/${r.id}`);
                }}
                rows={rows.map((r) => [
                  <Link key="name" href={`/admin/organizations/${r.id}`} onClick={(e) => e.stopPropagation()} className="underline-offset-2 hover:underline">
                    {r.name}
                  </Link>,
                  <span key="plan" className="capitalize">
                    {r.plan}
                  </span>,
                  whole(r.members),
                  compact(r.tokensSaved),
                  dollars(r.costMicros),
                ])}
              />
            </div>
            <div className="mt-4">
              <Disclosure summary="Create an organization">
                <CreateOrg plans={data.plans} />
              </Disclosure>
            </div>
          </Section>
        </>
      ) : null}
    </AdminPanel>
  );
}
