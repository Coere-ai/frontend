/**
 * The roles Coere is hiring for, as the careers page lists them. Each
 * slug is also the role an application is stored under
 * (job_applications.role, migration 20261211000000_admin_round), so a slug
 * never changes once people apply to it.
 */
export type Team = "Engineering" | "Marketing";

export type Role = {
  slug: RoleSlug;
  title: string;
  team: Team;
  type: string;
  location: string;
  pay: string;
  summary: string;
  responsibilities: string[];
  lookingFor: string[];
};

export const ROLE_SLUGS = ["software-engineer-intern", "marketing-officer"] as const;
export type RoleSlug = (typeof ROLE_SLUGS)[number];

const LOCATION = "San Francisco, CA";
const PAY = "$30 an hour and equity. Terms negotiable.";

export const teams: Team[] = ["Engineering", "Marketing"];

export const roles: Role[] = [
  {
    slug: "software-engineer-intern",
    title: "Software Engineer Intern",
    team: "Engineering",
    type: "Internship",
    location: LOCATION,
    pay: PAY,
    summary: "Build the Chrome extension, the site and the server that hold people's memory, with the founders.",
    responsibilities: [
      "Ship features from the first line to people using them",
      "Work across the extension, the dashboard and the API",
      "Write tests and plain commits, and show your work each week",
    ],
    lookingFor: [
      "TypeScript and React, from school, work or your own projects",
      "Something you built that we can try",
      "Care for privacy and for the small details people notice",
    ],
  },
  {
    slug: "marketing-officer",
    title: "Marketing Officer",
    team: "Marketing",
    type: "Hours negotiable",
    location: LOCATION,
    pay: PAY,
    summary: "Tell people why their AI memory should belong to them, and bring Coere to them.",
    responsibilities: [
      "Plan and run launches, posts and short videos",
      "Write clear words for the site, emails and social",
      "Measure what brings people in, and do more of it",
    ],
    lookingFor: [
      "Content or campaigns you made that people liked",
      "Clear, plain writing",
      "Curiosity about AI and the people who use it",
    ],
  },
];

export function roleBySlug(slug: string): Role | undefined {
  return roles.find((r) => r.slug === slug);
}

export function isRoleSlug(raw: unknown): raw is RoleSlug {
  return typeof raw === "string" && (ROLE_SLUGS as readonly string[]).includes(raw);
}
