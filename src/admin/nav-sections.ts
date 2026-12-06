/**
 * The panel's sections as the sidebar groups them. Pure, so the tests pin
 * that every section is listed once, under one group, and which row a path
 * lights up.
 */

export type NavIcon =
  | "statistics"
  | "analytics"
  | "users"
  | "organizations"
  | "interested"
  | "growth"
  | "retention"
  | "custom"
  | "inbox"
  | "access"
  | "hiring"
  | "subscriptions"
  | "spending"
  | "limits"
  | "security"
  | "email"
  | "launch"
  | "database"
  | "dev";

export interface AdminSection {
  /** The panel id: the last part of the path, "statistics" for /admin itself. */
  id: NavIcon;
  href: string;
  label: string;
}

export interface AdminGroup {
  label: string;
  sections: readonly AdminSection[];
}

export const ADMIN_GROUPS: readonly AdminGroup[] = [
  {
    label: "Overview",
    sections: [
      { id: "statistics", href: "/admin", label: "Statistics" },
      { id: "analytics", href: "/admin/analytics", label: "Analytics" },
    ],
  },
  {
    label: "People",
    sections: [
      { id: "users", href: "/admin/users", label: "Users" },
      { id: "organizations", href: "/admin/organizations", label: "Organizations" },
      { id: "interested", href: "/admin/interested", label: "Interested" },
    ],
  },
  {
    label: "Growth",
    sections: [
      { id: "growth", href: "/admin/growth", label: "Growth" },
      { id: "retention", href: "/admin/retention", label: "Retention" },
      { id: "custom", href: "/admin/custom", label: "Custom" },
    ],
  },
  {
    label: "Requests",
    sections: [
      { id: "inbox", href: "/admin/inbox", label: "Inbox" },
      { id: "access", href: "/admin/access", label: "Access" },
      { id: "hiring", href: "/admin/hiring", label: "Hiring" },
    ],
  },
  {
    label: "Money",
    sections: [
      { id: "subscriptions", href: "/admin/subscriptions", label: "Subscriptions" },
      { id: "spending", href: "/admin/spending", label: "Spending" },
      { id: "limits", href: "/admin/limits", label: "Limits" },
    ],
  },
  {
    label: "Trust",
    sections: [
      { id: "security", href: "/admin/security", label: "Security" },
      { id: "email", href: "/admin/email", label: "Email" },
    ],
  },
  {
    label: "Site",
    sections: [
      { id: "launch", href: "/admin/launch", label: "Launch" },
      { id: "database", href: "/admin/database", label: "Database" },
      { id: "dev", href: "/admin/dev", label: "Dev" },
    ],
  },
];

/** Every section in sidebar order. */
export const ADMIN_SECTIONS: readonly AdminSection[] = ADMIN_GROUPS.flatMap((g) => g.sections);

/** Old addresses that now live under another section, so the right row stays lit. */
const MOVED: Readonly<Record<string, string>> = { "/admin/cost": "/admin/spending", "/admin/waitlist": "/admin/interested" };

/** /admin is only its own page; every other section also owns the pages under it. */
export function isActive(href: string, pathname: string): boolean {
  const path = MOVED[pathname] ?? pathname;
  if (href === "/admin") return path === "/admin";
  return path === href || path.startsWith(`${href}/`);
}

/** The section a path belongs to, for the phone menu's button. Null outside the panel. */
export function sectionFor(pathname: string): AdminSection | null {
  return ADMIN_SECTIONS.find((s) => isActive(s.href, pathname)) ?? null;
}
