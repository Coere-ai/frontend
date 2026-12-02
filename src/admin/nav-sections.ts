/**
 * The panel's sections as the sidebar groups them. Pure, so the tests pin
 * that every section is listed once, under one group, and which row a path
 * lights up.
 */

/** A figure the sidebar can show beside a row, read by the shell on the server. */
export type NavCount = "accounts" | "organizations" | "interested";

export type NavIcon =
  | "statistics"
  | "analytics"
  | "users"
  | "organizations"
  | "interested"
  | "spending"
  | "limits"
  | "security"
  | "email"
  | "launch"
  | "database";

export interface AdminSection {
  /** The panel id: the last part of the path, "statistics" for /admin itself. */
  id: NavIcon;
  href: string;
  label: string;
  count?: NavCount;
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
      { id: "users", href: "/admin/users", label: "Users", count: "accounts" },
      { id: "organizations", href: "/admin/organizations", label: "Organizations", count: "organizations" },
      { id: "interested", href: "/admin/interested", label: "Interested", count: "interested" },
    ],
  },
  {
    label: "Money",
    sections: [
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

/** A sidebar count: 1,284 up to 9,999, then 12.4K, so the column never grows wide. */
export function navCount(n: number | null | undefined): string | null {
  if (n === null || n === undefined || !Number.isFinite(n) || n < 0) return null;
  const v = Math.round(n);
  if (v < 10_000) return v.toLocaleString("en-US");
  if (v < 1_000_000) return `${Math.round(v / 100) / 10}K`.replace(".0K", "K");
  return `${Math.round(v / 100_000) / 10}M`.replace(".0M", "M");
}
