"use client";

import { useCallback, useState } from "react";

import type { SchemaPayload } from "@/lib/admin/db/types";
import type { DatabasePayload, FoldersPayload } from "@/lib/admin/types";
import { bytes, whole } from "@/lib/dashboard/format";
import { Disclosure, StatusDot } from "@/stats/panel/parts";
import { Kpi, Section, Table } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { useAdminData } from "../use-admin-data";
import { TableBrowser } from "./browser/table-browser";
import { SchemaMap } from "./map/schema-map";

/**
 * The database and Storage at a glance. A table with Row Level Security
 * off is named at the top: every table must have it on, and the secret key
 * is the only thing meant to reach past it. The tables and the bucket
 * totals refresh each minute. The largest folders group every file in the
 * memory bucket, so they load on open and on refresh only.
 *
 * The map draws every table PostgREST exposes with its columns and foreign
 * keys, and the table browser under it reads and edits rows. The schema
 * loads once per visit and on refresh.
 */
export function DatabasePanel() {
  const { data, error, reload } = useAdminData<DatabasePayload>("/api/admin/database");
  const folders = useAdminData<FoldersPayload>("/api/admin/database/folders", { poll: false });
  const schema = useAdminData<SchemaPayload>("/api/admin/database/schema", { poll: false });
  const [browsing, setBrowsing] = useState<string | null>(null);
  const reloadFolders = folders.reload;
  const reloadSchema = schema.reload;
  const reloadAll = useCallback(() => {
    reload();
    reloadFolders();
    reloadSchema();
  }, [reload, reloadFolders, reloadSchema]);
  const browse = useCallback((name: string) => {
    setBrowsing(name);
    requestAnimationFrame(() => document.getElementById("section-table-browser")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, []);
  const off = data?.tables.filter((t) => !t.rls) ?? [];

  return (
    <AdminPanel title="Database" ready={!!data} error={error} reload={reloadAll}>
      {data ? (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Database size" value={bytes(data.tables.reduce((s, t) => s + t.bytes, 0))} />
            <Kpi label="Tables" value={whole(data.tables.length)} />
            <Kpi label="Rows, estimated" value={whole(data.tables.reduce((s, t) => s + t.rows, 0))} />
            <Kpi label="Storage" value={bytes(data.buckets.reduce((s, b) => s + b.bytes, 0))} />
          </section>
          <RlsWarning names={off.map((t) => `${t.schema}.${t.name}`)} />
          <Section title="Map">
            {schema.data ? <SchemaMap data={schema.data} onBrowse={browse} /> : <p className="text-[12.5px] text-[color:var(--color-muted)]">{schema.error ?? "Loading…"}</p>}
          </Section>
          <Section title="Table browser">
            {schema.data ? <TableBrowser data={schema.data} table={browsing ?? schema.data.tables.find((t) => t.name === "profiles")?.name ?? schema.data.tables[0]?.name ?? null} onTable={setBrowsing} /> : null}
          </Section>
          <Disclosure summary="Sizes and Row Level Security">
            <div className="space-y-8">
              <Section title="Tables">
                <div className="overflow-x-auto whitespace-nowrap">
                  <Table
                    head={["Table", "Rows, estimated", "Size", "Row Level Security", "Policies"]}
                    empty="No tables were reported."
                    rows={data.tables.map((t) => [
                      t.schema === "public" ? (
                        <button key="name" type="button" onClick={() => browse(t.name)} className="hover:underline">{`${t.schema}.${t.name}`}</button>
                      ) : (
                        `${t.schema}.${t.name}`
                      ),
                      whole(t.rows),
                      bytes(t.bytes),
                      t.rls ? "On" : <StatusDot key="off" tone="negative">Off</StatusDot>,
                      whole(t.policies),
                    ])}
                  />
                </div>
              </Section>
              <div className="grid gap-8 lg:grid-cols-2">
                <Section title="Storage buckets">
                  <Table head={["Bucket", "Files", "Size"]} empty="No buckets." rows={data.buckets.map((b) => [b.bucket, whole(b.objects), bytes(b.bytes)])} />
                </Section>
                <Section title="Largest folders in memory">
                  {folders.data ? (
                    <Table head={["Folder", "Files", "Size"]} empty="The memory bucket is empty." rows={folders.data.folders.map((f) => [f.label, whole(f.objects), bytes(f.bytes)])} />
                  ) : (
                    <p className="text-[12.5px] text-[color:var(--color-muted)]">{folders.error ?? "Loading…"}</p>
                  )}
                </Section>
              </div>
            </div>
          </Disclosure>
        </>
      ) : null}
    </AdminPanel>
  );
}

/** The tables with Row Level Security off, or nothing when there are none. */
export function RlsWarning({ names }: { names: string[] }) {
  if (names.length === 0) return null;
  return (
    <p role="alert" className="text-[13px] text-[color:var(--color-ink)]">
      <StatusDot tone="negative">
        Row Level Security is off on {names.join(", ")}. Turn it on in the SQL editor.
      </StatusDot>
    </p>
  );
}
