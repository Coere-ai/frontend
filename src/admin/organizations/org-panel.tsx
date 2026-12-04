"use client";

import { useRouter } from "next/navigation";

import { deleteOrganization } from "@/app/(app)/admin/organizations/actions";
import { addMember, revokeInvite } from "@/app/(app)/admin/organizations/member-actions";
import { Select } from "@/components/ui/select";
import type { OrgDetailPayload } from "@/lib/admin/types";
import { compact, day, dollars, whole } from "@/lib/dashboard/format";
import { Disclosure, MoreMenu } from "@/stats/panel/parts";
import { Kpi, Section, Table } from "@/stats/panel/ui";

import { AdminPanel } from "../admin-panel";
import { Button, Card, fieldClass, fieldStyle, Label, Status } from "../controls";
import { MemoryGraph } from "../memory-graph";
import { useAction } from "../use-action";
import { useAdminData } from "../use-admin-data";

import { MemberTable } from "./member-table";
import { OrgSettings } from "./org-settings";

const ADD_ROLES = [
  { value: "member", label: "Member" },
  { value: "admin", label: "Admin" },
];

/**
 * One organization: its totals, members, settings, open invites and graph,
 * and everything the operator changes on it. Every action reloads the
 * page's data, so the tables follow.
 */
export function OrgPanel({ id }: { id: string }) {
  const router = useRouter();
  const { data, error, reload } = useAdminData<OrgDetailPayload>(`/api/admin/organizations/${id}`);
  const { run, pending, message } = useAction(reload);

  const remove = () => {
    if (!data || !window.confirm(`Delete ${data.org.name}? Its shared graph goes too. Members keep their own accounts and memory.`)) return;
    run(async () => {
      const r = await deleteOrganization(id);
      if (r.ok) router.push("/admin/organizations");
      return r;
    });
  };

  return (
    <AdminPanel
      title={data?.org.name ?? "Organization"}
      back={{ href: "/admin/organizations", label: "Organizations" }}
      line={data ? `${data.org.slug}, ${data.org.plan} plan, made ${day(data.org.createdAt)}` : undefined}
      ready={!!data}
      error={error}
      reload={reload}
    >
      {data ? (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Kpi label="Members" value={whole(data.totals.members || data.members.length)} />
            <Kpi label="Tokens saved" value={compact(data.totals.tokensSaved)} />
            <Kpi label="Memories" value={compact(data.totals.memories)} />
            <Kpi label="Chats" value={compact(data.totals.chats)} />
            <Kpi label="AI cost" value={dollars(data.totals.costMicros)} />
          </section>
          <Section title="Members">
            <MemberTable data={data} run={run} pending={pending} />
            <div className="mt-3">
              <Status text={message} />
            </div>
            <div className="mt-4">
              <Disclosure summary="Add a member or admin">
                <form action={(fd) => run(() => addMember(id, fd))} className="grid max-w-3xl gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
                  <div>
                    <Label htmlFor="add-login">Account</Label>
                    <input id="add-login" name="login" required placeholder="Username of an account" autoComplete="off" className={fieldClass} style={fieldStyle} />
                  </div>
                  <div>
                    <Label htmlFor="add-role">Role</Label>
                    <Select tone="panel" id="add-role" name="role" defaultValue="member" options={ADD_ROLES} />
                  </div>
                  <Button strong disabled={pending}>
                    Add
                  </Button>
                </form>
              </Disclosure>
            </div>
          </Section>
          <Section title="Open invites">
            <Table
              left={2}
              head={["Invited", "Role", "Sent", "Expires", ""]}
              empty="No invite is waiting."
              rows={data.invites.map((i) => [
                i.name,
                i.role,
                day(i.createdAt),
                day(i.expiresAt),
                <MoreMenu key="revoke" label={`Invite for ${i.name}: actions`} items={[{ label: "Revoke", danger: true, disabled: pending, onSelect: () => run(() => revokeInvite(id, i.id)) }]} />,
              ])}
            />
          </Section>
          <Section title="Shared knowledge graph">
            <MemoryGraph url={`/api/admin/organizations/${id}/memory`} what="this organization's" />
          </Section>
          <Disclosure summary="Settings">
            <div className="space-y-4">
              <OrgSettings key={`${data.org.name}${data.org.plan}${data.org.sharedSections.join()}`} data={data} run={run} pending={pending} />
              <Card title="Delete the organization" def="Its shared graph goes too. Members keep their own accounts and memory.">
                <Button type="button" disabled={pending} onClick={remove}>
                  Delete {data.org.name}
                </Button>
              </Card>
            </div>
          </Disclosure>
        </>
      ) : null}
    </AdminPanel>
  );
}
