"use client";

import Link from "@/site/i18n/link";
import { useState } from "react";
import { roles, type Role, type Team } from "@/site/content/roles";
import { JobDetail } from "./job-detail";
import { Underlined } from "@/site/ui/underlined";

/**
 * The careers page's first screen: the open roles on the left, the picked
 * role on the right. On small screens the right side is skipped and each
 * role opens its own page, with the application form.
 *
 * `team` comes from the Careers menu, which links straight to one team.
 */
export function JobBoard({ team }: { team?: Team }) {
  const listed = team ? roles.filter((role) => role.team === team) : roles;
  const shownRoles = listed.length ? listed : roles;
  const [picked, setPicked] = useState<string | null>(null);
  const shown: Role | undefined = shownRoles.find((role) => role.slug === picked) ?? shownRoles[0];

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] lg:gap-14">
      <div>
        <p className="text-[13px] text-neutral-500 dark:text-white/60">
          {shownRoles.length} open {shownRoles.length === 1 ? "role" : "roles"}
        </p>
        <ul className="mt-3 divide-y divide-neutral-200 border-y border-neutral-200 dark:divide-white/10 dark:border-white/10">
          {shownRoles.map((role) => {
            const active = role.slug === shown?.slug;
            return (
              <li key={role.slug}>
                <button type="button" onClick={() => setPicked(role.slug)} aria-pressed={active} className="group hidden w-full py-4 text-left lg:block">
                  <RoleRow role={role} active={active} />
                </button>
                <Link href={`/careers/${role.slug}`} className="group block py-4 lg:hidden">
                  <RoleRow role={role} active={false} />
                </Link>
              </li>
            );
          })}
        </ul>
        <p className="mt-6 text-[14px] leading-relaxed text-neutral-500 dark:text-white/60">Compensation for both: $30 an hour and equity. Terms negotiable.</p>
      </div>
      <div className="hidden lg:sticky lg:top-28 lg:block lg:self-start">{shown ? <JobDetail role={shown} /> : null}</div>
    </div>
  );
}

/** One role in the list. The picked one is underlined in black, or white on a dark page. */
function RoleRow({ role, active }: { role: Role; active: boolean }) {
  return (
    <>
      <span className="block text-[16px] font-medium text-neutral-950 dark:text-white">
        <Underlined on={active}>{role.title}</Underlined>
      </span>
      <span className="mt-1 block text-[13px] text-neutral-500 dark:text-white/60">
        {role.team}, {role.type}, {role.location}
      </span>
    </>
  );
}
