"use client";

import Link from "next/link";
import { Fragment, useState } from "react";

import { removeMember, setMemberAccess, setMemberRole } from "@/app/(app)/admin/organizations/member-actions";
import type { AdminResult } from "@/lib/admin/action";
import type { OrgDetailPayload, OrgMemberRow } from "@/lib/admin/types";
import { compact, day, dollars } from "@/lib/dashboard/format";
import type { OrgAccess } from "@/lib/org/access";
import { MoreMenu } from "@/stats/panel/parts";
import { bodyCellClass, EmptyCard, headCellClass } from "@/stats/panel/ui";

import { MemberAccessEditor } from "./access-editor";

type Run = (act: () => Promise<AdminResult>) => void;

/** What one access object allows, in a few words. */
function accessWords(a: OrgAccess, role: string): string {
  const reads = role === "admin" || a.read === "all" ? "reads all" : a.read.length ? `reads ${a.read.join(", ")}` : "reads nothing";
  return `${reads}, ${a.contribute ? "adds" : "does not add"}`;
}

/**
 * The members with their roles, access and totals, one line each. The
 * role change, the access editor and Remove wait in each row's "..."
 * menu. The operator may make the last admin a member or remove them,
 * which no admin may; the page asks first, since the organization is then
 * left with nobody to run it.
 */
export function MemberTable({ data, run, pending }: { data: OrgDetailPayload; run: Run; pending: boolean }) {
  const [editing, setEditing] = useState<string | null>(null);
  const admins = data.members.filter((m) => m.role === "admin").length;
  const orgId = data.org.id;
  const shared = data.sections.filter((s) => data.org.sharedSections.includes(s.key));
  const lastAdmin = (m: OrgMemberRow) => m.role === "admin" && admins <= 1;

  const changeRole = (m: OrgMemberRow, to: string) => {
    if (to === "member" && lastAdmin(m) && !window.confirm("This is the organization's only admin. Make them a member anyway?")) return;
    run(() => setMemberRole(orgId, m.userId, to));
  };
  const remove = (m: OrgMemberRow) => {
    const words = lastAdmin(m) ? `${m.name} is the only admin. Remove them anyway?` : `Remove ${m.name} from the organization?`;
    if (window.confirm(words)) run(() => removeMember(orgId, m.userId));
  };

  if (data.members.length === 0) return <EmptyCard>Nobody is in this organization.</EmptyCard>;
  const cell = `${bodyCellClass} text-right tabular-nums`;
  return (
    <div className="overflow-x-auto rounded-xl border" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <table className="w-full text-[13px] whitespace-nowrap">
        <thead>
          <tr>
            {["Member", "Role", "Access", "Joined", "Tokens saved", "Cost", ""].map((h, i) => (
              <th key={i} className={`${headCellClass} ${i < 3 ? "text-left" : "text-right"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.members.map((m) => (
            <Fragment key={m.userId}>
              <tr className="border-t" style={{ borderColor: "var(--color-rule-subtle)" }}>
                <td className={bodyCellClass}>
                  <Link href={`/admin/users/${m.userId}`} title={m.username ?? undefined} className="underline-offset-2 hover:underline">
                    {m.name}
                  </Link>
                </td>
                <td className={`${bodyCellClass} capitalize`}>{m.role}</td>
                <td className={`${bodyCellClass} text-[color:var(--color-muted)]`}>
                  {accessWords(m.effective, m.role)}
                  {m.access ? "" : " (default)"}
                  {m.shareMemory ? "" : ", not sharing"}
                </td>
                <td className={cell}>{day(m.joinedAt)}</td>
                <td className={cell}>{m.shareUsage ? compact(m.tokensSaved) : <span className="text-[color:var(--color-muted-soft)]">Not shared</span>}</td>
                <td className={cell}>{dollars(m.costMicros)}</td>
                <td className="w-12 px-2 py-2 text-right">
                  <MoreMenu
                    label={`${m.name}: actions`}
                    items={[
                      { label: m.role === "admin" ? "Make member" : "Make admin", disabled: pending, onSelect: () => changeRole(m, m.role === "admin" ? "member" : "admin") },
                      { label: editing === m.userId ? "Close access" : "Edit access", disabled: pending, onSelect: () => setEditing(editing === m.userId ? null : m.userId) },
                      { label: "Remove", danger: true, disabled: pending, onSelect: () => remove(m) },
                    ]}
                  />
                </td>
              </tr>
              {editing === m.userId ? (
                <tr>
                  <td colSpan={7} className="px-4 py-3 whitespace-normal">
                    <MemberAccessEditor
                      value={m.effective}
                      sections={shared}
                      disabled={pending}
                      onSave={(access) => run(() => setMemberAccess(orgId, m.userId, access))}
                      onReset={() => run(() => setMemberAccess(orgId, m.userId, null))}
                    />
                  </td>
                </tr>
              ) : null}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
