/**
 * Every admin page, section, tile, chart, table, setting and action in one
 * list: what it is called, the page it is on, the DOM id it carries there,
 * what kind of thing it is, the words people search it by, a short
 * definition, and where its live figure comes from when it has one.
 *
 * Spotlight (Cmd+I) searches it, the assistant (Cmd+U) is told about it in
 * its system prompt and searches it with a tool, and both jump to an
 * entry's anchor. The tiles and sections set their anchors from their own
 * labels (anchor.ts), so the anchors below are built the same way, and the
 * registry test checks each one is unique and found in the pages' source.
 *
 * Pure and client safe: no server import, no network.
 */

import { ADMIN_SECTIONS, type NavIcon } from "../nav-sections";

import { areaLabel, KNOWN_TABLES, tableAnchor } from "../database/areas";

import { anchorId, slug } from "./anchor";

export type AdminPageId = NavIcon;

export type EntryKind = "page" | "section" | "tile" | "chart" | "table" | "action" | "setting";

/** The admin data routes a live figure can come from (readers.ts builds each address). */
export type ReaderId = "statistics" | "activity" | "growth" | "retention" | "cost" | "users" | "email" | "security" | "limits" | "organizations" | "interested" | "builds";

/** How a figure is written: counts, micro dollars, a share, a signed change, bytes, seconds, hours, days or a ratio. */
export type ValueFormat = "count" | "money" | "percent" | "signed" | "bytes" | "seconds" | "hours" | "days" | "ratio";

export interface LiveValue {
  reader: ReaderId;
  /** A dotted path into the reader's answer; `.length` counts a list. */
  path: string;
  format: ValueFormat;
}

/** What an action entry does when picked, besides going to its anchor. */
export type EntryTool = "terminal" | "security" | "keys" | "assistant";

export interface RegistryEntry {
  /** `page.slug`, stable, used by the assistant's links and the tests. */
  id: string;
  label: string;
  page: AdminPageId;
  /** The page's path, such as /admin/growth. */
  path: string;
  /** The DOM id on that page, or null for the page itself and for tools. */
  anchor: string | null;
  kind: EntryKind;
  keywords: readonly string[];
  /** One or two short plain sentences. */
  definition: string;
  value?: LiveValue;
  tool?: EntryTool;
  /** An action that downloads a file: the admin route to fetch. */
  download?: string;
}

const PAGE_PATH = new Map(ADMIN_SECTIONS.map((s) => [s.id, s.href]));
const PAGE_LABEL = new Map(ADMIN_SECTIONS.map((s) => [s.id, s.label]));

export const pagePath = (page: AdminPageId): string => PAGE_PATH.get(page) ?? "/admin";
export const pageLabel = (page: AdminPageId): string => PAGE_LABEL.get(page) ?? "Admin";

type Opts = { keywords?: readonly string[]; value?: LiveValue; anchor?: string; id?: string };

const v = (reader: ReaderId, path: string, format: ValueFormat): LiveValue => ({ reader, path, format });

function entry(page: AdminPageId, kind: EntryKind, label: string, definition: string, anchor: string | null, o: Opts = {}): RegistryEntry {
  return {
    id: o.id ?? `${page}.${kind === "page" ? "page" : slug(o.anchor ?? label) || kind}`,
    label,
    page,
    path: pagePath(page),
    anchor,
    kind,
    keywords: o.keywords ?? [],
    definition,
    value: o.value,
  };
}

const page = (p: AdminPageId, definition: string, keywords: readonly string[] = []) => entry(p, "page", pageLabel(p), definition, null, { keywords, id: `${p}.page` });
const tile = (p: AdminPageId, label: string, definition: string, o: Opts = {}) => {
  const anchor = o.anchor ?? anchorId("tile", label);
  return entry(p, "tile", label, definition, anchor, { ...o, id: o.id ?? `${p}.${anchor}` });
};
const block = (kind: "section" | "chart" | "table" | "setting") => (p: AdminPageId, title: string, definition: string, o: Opts = {}) => {
  const anchor = o.anchor ?? anchorId("section", title);
  return entry(p, kind, title, definition, anchor, { ...o, id: o.id ?? `${p}.${anchor}` });
};
const section = block("section");
const chart = block("chart");
const table = block("table");
const setting = block("setting");
const action = (p: AdminPageId, label: string, definition: string, anchor: string | null, o: Opts & { tool?: EntryTool } = {}): RegistryEntry => ({
  ...entry(p, "action", label, definition, anchor, { ...o, id: o.id ?? `${p}.action-${slug(label)}` }),
  tool: o.tool,
});

const SAVINGS = "Tokens saved are the original context tokens less the tokens injected, floored at 0.";

export const REGISTRY: readonly RegistryEntry[] = [
  // Statistics, /admin
  page("statistics", "The product's running totals, activity over a range, the year graph, peak times and top lists.", ["overview", "home", "dashboard", "totals"]),
  tile("statistics", "Accounts", "Every account that exists now.", { keywords: ["users", "accounts total", "people"], value: v("statistics", "totals.accounts", "count") }),
  tile("statistics", "Active today", "Accounts whose Coere reached coere.ai since midnight UTC. A browser left open also counts.", { keywords: ["dau", "today"], value: v("activity", "totals.activeToday", "count") }),
  tile("statistics", "Active in 7 days", "Accounts whose Coere reached coere.ai in the last 7 days. A browser left open also counts.", { keywords: ["wau", "weekly active"], value: v("activity", "totals.active7d", "count") }),
  tile("statistics", "Active in 30 days", "Accounts whose Coere reached coere.ai in the last 30 days. A browser left open also counts.", { keywords: ["mau", "monthly active"], value: v("activity", "totals.active30d", "count") }),
  tile("statistics", "Confirmed sign ups", "Accounts that confirmed their email in the range, against the range before.", { keywords: ["signups", "new accounts", "registrations"], value: v("activity", "totals.signUps", "count") }),
  tile("statistics", "Chats saved", "Chats saved in the range, against the range before. Counted only while a person shares usage statistics.", { keywords: ["saves", "captures"], value: v("activity", "totals.chatsSaved", "count") }),
  tile("statistics", "Memory sent", "Times memory was sent into a chat in the range. Counted only while a person shares usage statistics.", { keywords: ["injections", "context sent"], value: v("activity", "totals.memorySent", "count") }),
  tile("statistics", "Tokens moved", "Tokens of memory sent into chats in the range. Counted only while a person shares usage statistics.", { keywords: ["tokens sent"], value: v("activity", "totals.tokensSent", "count") }),
  tile("statistics", "AI tokens", "Input and output tokens of Coere's own AI calls in the range. Counts everyone.", { keywords: ["llm tokens", "usage"], value: v("activity", "totals.aiTokens", "count") }),
  tile("statistics", "AI spend", "What Coere's own AI calls cost in the range. Counts everyone.", { keywords: ["cost", "money", "spend"], value: v("activity", "totals.aiCostMicros", "money") }),
  chart("statistics", "The last year", "One square a UTC day. Brighter is more, in four steps that each hold about a quarter of the days with any.", { keywords: ["year graph", "heatmap", "calendar"] }),
  chart("statistics", "Peak times", "An average hour over the range in the chosen zone. An account counts once in each hour it was active.", { keywords: ["busy hours", "heat"] }),
  chart("statistics", "What moved where", "Chats saved from each AI and memory sent into each AI.", { keywords: ["ai breakdown", "chatgpt", "claude", "gemini"] }),
  chart("statistics", "Trends by day", "One line by day for a picked figure over the range.", { keywords: ["trend", "line chart"] }),
  section("statistics", "Download CSV", "The page's aggregates as files to save, never a row per person. They sit in the Export menu.", { keywords: ["export", "csv", "download"], anchor: "export-menu", id: "statistics.section-download-csv" }),
  section("statistics", "What the product holds", "Memories, chats and storage held now, and lifetime flows.", { keywords: ["holdings", "lifetime"] }),
  tile("statistics", "Organizations", "Organizations that exist now.", { keywords: ["orgs", "teams"], value: v("statistics", "totals.organizations", "count") }),
  tile("statistics", "Memories", "Memories the product holds now, across every backup.", { value: v("statistics", "totals.memories", "count") }),
  tile("statistics", "Chats in memory", "Chats the stored memories came from, as of now.", { value: v("statistics", "totals.chats", "count") }),
  tile("statistics", "Storage", "Bytes held in storage now.", { keywords: ["bytes", "size"], value: v("statistics", "totals.storageBytes", "bytes") }),
  tile("statistics", "Tokens saved", `All time. ${SAVINGS}`, { keywords: ["savings"], value: v("statistics", "totals.tokensSaved", "count") }),
  tile("statistics", "Context imports", "All time context imports.", { value: v("statistics", "totals.contextImports", "count") }),
  tile("statistics", "Transfers", "All time chat transfers.", { value: v("statistics", "totals.transfers", "count") }),
  tile("statistics", "Extractions", "All time extractions.", { value: v("statistics", "totals.extractions", "count") }),
  tile("statistics", "Cori chats", "All time Cori chats.", { value: v("statistics", "totals.coriChats", "count") }),
  tile("statistics", "Actions", "All time action runs.", { value: v("statistics", "totals.actionRuns", "count") }),
  table("statistics", "Top accounts by tokens saved", "The accounts that saved the most tokens.", { keywords: ["leaderboard", "top users"] }),
  table("statistics", "Top organizations by tokens saved", "The organizations that saved the most tokens.", { keywords: ["leaderboard", "top orgs"] }),

  // Analytics
  page("analytics", "Site traffic: views, visitors, time on page, sources, places and what people read.", ["traffic", "visitors", "web analytics"]),
  tile("analytics", "Total views", "Every page view counted, all time, from browsers that accepted cookies.", { keywords: ["pageviews"] }),
  tile("analytics", "Views, last 24h", "Page views in the last 24 hours.", { keywords: ["pageviews today"] }),
  tile("analytics", "Unique visitors", "Browsers counted once each in the range, from browsers that accepted cookies.", { keywords: ["uniques", "visitors"] }),
  tile("analytics", "Average time", "The mean time a view had the tab in front. One tab left open moves it.", { keywords: ["time on page", "duration"] }),
  tile("analytics", "Conversion rate", "Views that opened a primary call to action, over all views.", { keywords: ["conversions"] }),
  chart("analytics", "Traffic", "Views and visitors over time.", { keywords: ["views chart"] }),
  section("analytics", "What they use", "Devices, browsers and operating systems.", { keywords: ["device", "browser", "os"] }),
  section("analytics", "How they found the site", "Referrers and campaign sources.", { keywords: ["referrers", "sources", "utm"] }),
  section("analytics", "Where people are", "Countries, regions and cities on a map.", { keywords: ["geo", "map", "countries"] }),
  section("analytics", "What they read", "The sections people read most.", { keywords: ["reading", "content"] }),

  // Users
  page("users", "Every account with plan, status, devices, spend and activity, and sign ups by day.", ["accounts", "people", "members"]),
  tile("users", "Accounts", "Every account that exists now.", { keywords: ["users total"], value: v("users", "counts.accounts", "count") }),
  tile("users", "Suspended", "Accounts an admin suspended. Every request from them is refused.", { keywords: ["blocked users", "banned"], value: v("users", "counts.suspended", "count") }),
  tile("users", "Live devices", "Connected Coere browsers that still work.", { keywords: ["devices", "browsers", "extensions"], value: v("users", "counts.liveDevices", "count") }),
  tile("users", "Cost this month", "AI spend of every account this UTC month.", { keywords: ["spend"], value: v("users", "counts.monthCostMicros", "money") }),
  chart("users", "Confirmed sign ups by day", "Accounts that confirmed their email, by day.", { keywords: ["signups chart"] }),
  // On one account's own page, /admin/users/<id>, so they carry no anchor on /admin/users.
  entry("users", "setting", "Dollar limits", "A blank field follows the plan. Until the free first build finishes, the first build allowance applies in place of the monthly and daily limits; after it, the month counts only spend after the build.", null, { id: "users.dollar-limits", keywords: ["account limits", "own limits"] }),
  entry("users", "setting", "Set a new password", "For a person who wrote to the contact email. Nothing is emailed, and Coere browsers stay connected until Revoke every device.", null, { id: "users.set-a-new-password", keywords: ["reset password", "forgot password"] }),
  entry("users", "setting", "Reset memory", "Deletes the account's memory copy on coere.ai and its build checkpoints, opens the free first build again, and has its Coere wipe its memory and show Start again. The account, plan, devices, saved chats, spend and usage stay.", null, { id: "users.reset-memory", keywords: ["reset memory", "restart build", "memory reset", "start over", "broken build"] }),
  entry("users", "setting", "Reset everything", "Deletes every saved chat and the memory of the account, on coere.ai and in its browser, with its forgotten facts, blocked topics and left out chats, and opens the free first build again. Its Coere opens onboarding, so the person saves chats and builds memory again. The account, sign in, plan, devices, settings, spend and usage stay.", null, { id: "users.reset-everything", keywords: ["reset everything", "reset all", "full reset", "fresh install", "start from scratch", "wipe chats"] }),
  entry("users", "setting", "Developer account", "Shows this account the extension's developer views: API cost, speed, token and time figures and Restart onboarding. Every other account never sees them.", null, { id: "users.developer-account", keywords: ["developer", "dev tools", "testing account", "dev on", "dev off"] }),
  entry("users", "setting", "Delete account", "Deletes the account as its own Delete account does, after a confirm that shows what goes. The only admin of an organization is refused.", null, { id: "users.delete-account", keywords: ["delete user", "remove account", "users delete"] }),
  table("users", "Accounts", "Accounts with plan, organization, devices, spend and activity, 50 a page.", { keywords: ["user list", "search users"] }),

  // Organizations
  page("organizations", "Organizations with plan, members, tokens saved and AI cost.", ["orgs", "teams", "companies"]),
  tile("organizations", "Organizations", "Organizations that exist now.", { value: v("organizations", "rows.length", "count") }),
  tile("organizations", "Members", "Members across every organization."),
  tile("organizations", "Tokens saved", `Across every organization. ${SAVINGS}`),
  tile("organizations", "AI cost", "AI spend across every organization."),
  table("organizations", "Every organization", "Each organization with its plan and totals.", { keywords: ["org list"] }),
  setting("organizations", "Create an organization", "Make an organization and name its first admin.", { keywords: ["new org", "add team"] }),

  // Interested
  page("interested", "The developer waitlist and the interest lists for Connect and Teams.", ["waitlist", "leads", "interest"]),
  tile("interested", "Last 7 days", "People who joined the list in the last 7 days."),
  tile("interested", "Last 30 days", "People who joined the list in the last 30 days."),
  chart("interested", "Joined by day", "People who joined the list, by day.", { keywords: ["waitlist chart"] }),
  table("interested", "Newest", "The newest people on the list.", { keywords: ["waitlist emails"] }),

  // Growth
  page("growth", "Users and growth rates, sources, the funnel, invites and referrals, active people, usage, tokens saved, cost per account and timings.", ["growth rate", "acquisition"]),
  tile("growth", "Users", "Accounts at the end of the range: confirmed sign ups less deleted accounts.", { keywords: ["user count", "total users"], value: v("growth", "summary.usersTotal", "count") }),
  tile("growth", "New users", "Confirmed sign ups over the range.", { keywords: ["signups", "new accounts"], value: v("growth", "summary.newUsers", "count") }),
  tile("growth", "New users, week over week", "New users in the last 7 days against the 7 days before.", { anchor: "tile-new-users-week-over-week", keywords: ["wow", "weekly growth"], value: v("growth", "summary.week.growth", "signed") }),
  tile("growth", "User base, week over week", "Users now against users a week ago.", { keywords: ["wow", "base growth"], value: v("growth", "summary.week.baseGrowth", "signed") }),
  tile("growth", "Month over month", "Last full month's new users against the month before. The line gives this month so far against the same days of last month.", { keywords: ["mom", "monthly growth"], value: v("growth", "summary.lastMonth.growth", "signed") }),
  tile("growth", "Compound monthly growth", "(end / start) ^ (1 / months) less 1, from the users at the end of the first full month to the end of the last. Needs two full months in the range.", { keywords: ["cmgr", "compound"], value: v("growth", "summary.compound.rate", "signed") }),
  tile("growth", "Activation rate", "Accounts a week old that built a memory in their first week.", { keywords: ["activation", "onboarding"], value: v("growth", "summary.activation.rate", "percent") }),
  tile("growth", "Deleted accounts", "Accounts deleted over the range, by the person or an admin. Users leaves them out.", { keywords: ["deletions", "churn"] }),
  chart("growth", "Users over time", "Users at the end of each bucket.", { keywords: ["user growth chart"] }),
  chart("growth", "New users by period", "New users per day, week or month, with the range's grain.", { anchor: "section-new-users-by-period", keywords: ["signups chart", "new users chart"] }),
  chart("growth", "Sign ups by source", "Invite is a sign up with an invite link, referral one with a referral link, organic the rest.", { keywords: ["sources", "acquisition channels", "organic"] }),
  chart("growth", "Sign ups by utm source", "The utm_source of the link a person came by. None means the link named no source.", { keywords: ["utm", "campaigns"] }),
  chart("growth", "Funnel", "Site visitors and installs are counted on their own. From step 4 on each step is a share of the one before, and steps 5 to 7 follow the accounts made in the range.", { keywords: ["conversion funnel", "steps"] }),
  section("growth", "Site visitors", "Browsers that accepted cookies and opened the site in the range. Not the same people as the sign ups.", { anchor: "funnel-site-visitors", keywords: ["visits"] }),
  section("growth", "Installs reported", "Installs in the range from Coere versions that send the install ping.", { anchor: "funnel-installs", keywords: ["installs"] }),
  section("growth", "Extension connected", "Accounts made in the range that connected Coere within 30 days.", { anchor: "funnel-extension-connected" }),
  section("growth", "First memory built", "Accounts made in the range that built a first memory within 30 days.", { anchor: "funnel-first-memory" }),
  section("growth", "Active a week later", "Accounts made in the range with an active day 7 to 13 days after sign up.", { anchor: "funnel-active-day-7", keywords: ["day 7"] }),
  section("growth", "Invites and referrals", "Invites created, opened and redeemed, and the referral figures.", { keywords: ["invites", "referrals"] }),
  tile("growth", "Invites created", "Personal invite links made on Custom.", { value: v("growth", "summary.invites.created", "count") }),
  tile("growth", "Invites opened", "Invites opened at least once. The rate is over invites created.", { value: v("growth", "summary.invites.opened", "count") }),
  tile("growth", "Invites redeemed", "Invites used to make an account. The rate is over invites opened.", { value: v("growth", "summary.invites.redeemed", "count") }),
  tile("growth", "Referral links shared", "People who copied their referral link.", { value: v("growth", "summary.referrals.linksShared", "count") }),
  tile("growth", "Referral link opens", "Opens of any referral link.", { value: v("growth", "summary.referrals.linkOpens", "count") }),
  tile("growth", "Referral sign ups", "Accounts made through a referral link. Self referrals are held back and counted apart.", { value: v("growth", "summary.referrals.signups", "count") }),
  tile("growth", "Qualified", "Referrals whose friend verified their email, connected Coere and built a first memory within 30 days. Each pays $5 of credit.", { keywords: ["qualified referrals"], value: v("growth", "summary.referrals.qualified", "count") }),
  tile("growth", "Credit paid", "Referral credit paid, net of voids. The viral coefficient is referral sign ups over the users at the start of the range.", { keywords: ["rewards", "referral credit"], value: v("growth", "summary.referrals.creditPaidMicros", "money") }),
  section("growth", "Active people", "DAU, WAU, MAU and DAU/MAU on the range's last day.", { keywords: ["engagement"] }),
  tile("growth", "DAU", "People with at least one feature use on the range's last UTC day. Counts people who share usage statistics.", { keywords: ["daily active users"], value: v("growth", "summary.active.dau", "count") }),
  tile("growth", "WAU", "People active in the 7 days to that day.", { keywords: ["weekly active users"], value: v("growth", "summary.active.wau", "count") }),
  tile("growth", "MAU", "People active in the 30 days to that day.", { keywords: ["monthly active users"], value: v("growth", "summary.active.mau", "count") }),
  tile("growth", "DAU/MAU", "How many of the month's people come back each day.", { keywords: ["stickiness"], value: v("growth", "summary.active.dauMau", "percent") }),
  section("growth", "Seen", "Everyone whose Coere reached coere.ai, sharing or not. A browser left open also counts.", { anchor: "growth-seen", keywords: ["seen accounts"] }),
  chart("growth", "Active over time", "DAU, WAU and MAU over the range.", { keywords: ["engagement chart"] }),
  chart("growth", "Usage over time", "Chats saved, memories built, context imports and transfers over the range. Counted while a person shares usage statistics.", { keywords: ["usage chart", "features"] }),
  section("growth", "AI tokens, tokens saved and time saved", `AI tokens, tokens saved and time saved over the range. ${SAVINGS}`, { keywords: ["savings", "time saved"] }),
  tile("growth", "AI tokens", "Tokens used on AI calls over the range.", { value: v("growth", "summary.tokens.ai", "count") }),
  tile("growth", "Tokens saved", SAVINGS, { keywords: ["savings"], value: v("growth", "summary.tokens.saved", "count") }),
  tile("growth", "Time saved", "The original context read again by hand at 238 words a minute, at 0.75 words a token: tokens x 45 / 238 seconds.", { keywords: ["hours saved"], value: v("growth", "summary.tokens.timeSavedSeconds", "seconds") }),
  chart("growth", "Tokens over time", "AI tokens, tokens saved or time saved per bucket.", { anchor: "section-tokens-over-time", keywords: ["tokens chart"] }),
  section("growth", "Cost per account", "Cost per seen account and the average first build cost.", { keywords: ["unit economics", "cost per user"] }),
  tile("growth", "Cost per seen account", "Last full month's AI cost over accounts seen that month.", { keywords: ["cost per user"], value: v("growth", "summary.costPerSeen.perSeenMicros", "money") }),
  tile("growth", "Average first build cost", "Average AI cost of a first memory build in the range. Approximate: a reset of the first build moves it.", { keywords: ["first build"], value: v("growth", "summary.firstBuildCost.avgMicros", "money") }),
  chart("growth", "AI cost per account", "Each bucket's AI cost over the accounts seen in it, and over its active people. Active counts only people who share usage statistics, so it reads higher.", { anchor: "section-ai-cost-per-account", keywords: ["cost per active user"] }),
  table("growth", "Timings", "Wall clock in the browser. Extract all and a memory build are timed per chat; p50 and p90 are read from 12 buckets.", { keywords: ["latency", "speed", "p90", "extraction time"] }),
  table("growth", "By AI site", "Memory sent counts context imports and transfers into a chat on that site. Extract all p50 is per chat.", { keywords: ["chatgpt", "claude", "gemini", "sites"] }),
  table("growth", "Referrals", "Every referral with its status; void or restore one.", { keywords: ["referral list", "void referral"] }),

  // Retention
  page("retention", "Cohorts, D1 D7 D30, install retention, joins against leaves, churned and resurrected, usage per retained user and uninstalls.", ["churn", "cohorts", "stickiness"]),
  tile("retention", "D1", "Accounts at least a day old that were active on day 1 after sign up. Active is a feature use that UTC day, from people who share usage statistics.", { keywords: ["day 1 retention"], value: v("retention", "summary.d1.rate", "percent") }),
  tile("retention", "D7", "Accounts at least 7 days old that were active on day 7 after sign up. Active is a feature use that UTC day, from people who share usage statistics.", { keywords: ["day 7 retention"], value: v("retention", "summary.d7.rate", "percent") }),
  tile("retention", "D30", "Accounts at least 30 days old that were active on day 30 after sign up. Active is a feature use that UTC day, from people who share usage statistics.", { keywords: ["day 30 retention"], value: v("retention", "summary.d30.rate", "percent") }),
  tile("retention", "Installs that made an account", "Installs reported in the range that went on to make an account.", { keywords: ["install conversion"], value: v("retention", "summary.installs.withAccountRate", "percent") }),
  tile("retention", "Installs kept 1 day", "Installs still in place on day 1. Only Coere versions that send the install ping count.", { value: v("retention", "summary.installs.kept1.rate", "percent") }),
  tile("retention", "Installs kept 7 days", "Installs still in place on day 7. Only Coere versions that send the install ping count.", { value: v("retention", "summary.installs.kept7.rate", "percent") }),
  tile("retention", "Installs kept 30 days", "Installs still in place on day 30. Only Coere versions that send the install ping count.", { value: v("retention", "summary.installs.kept30.rate", "percent") }),
  tile("retention", "Median time to first memory", "Median time from sign up to the first finished memory build.", { keywords: ["time to value"], value: v("retention", "summary.firstMemory.medianHours", "hours") }),
  tile("retention", "Memory backup on", "Live accounts with memory backup on, as of now.", { keywords: ["sync", "backup"], value: v("retention", "summary.backup.syncShare", "percent") }),
  tile("retention", "With a backup file", "Live accounts that have a memory file stored.", { value: v("retention", "summary.backup.fileShare", "percent") }),
  tile("retention", "Average account lifetime", "Sign up to last active day, over accounts gone inactive.", { keywords: ["lifetime"], value: v("retention", "summary.lifetime.meanDays", "days") }),
  tile("retention", "Average age of live accounts", "Average days since sign up of live accounts.", { value: v("retention", "summary.lifetime.meanAgeDays", "days") }),
  table("retention", "Weekly cohorts", "Each row is the live accounts that signed up in one week (from Monday, UTC) and share usage statistics; a cell is the share active in week N. Cohorts read high if people who leave also delete.", { keywords: ["cohort grid", "cohort table"] }),
  chart("retention", "Joins and leaves by week", "Deleted is an account deleted that week; removed Coere, its last linked install removed; went inactive, its last active day 30 days before. An account can leave in more than one way, so leaves are never added up.", { keywords: ["net change", "leaves"] }),
  section("retention", "Churned and resurrected", "Accounts that went inactive and accounts that came back.", { keywords: ["churn"] }),
  tile("retention", "Churned", "Went inactive: no active day in the 30 days after their last.", { keywords: ["churn"], value: v("retention", "summary.churned", "count") }),
  tile("retention", "Resurrected", "Active again after more than 30 days away.", { value: v("retention", "summary.resurrected", "count") }),
  tile("retention", "Quick ratio", "Joins and resurrected over churned and deleted.", { value: v("retention", "summary.quickRatio", "ratio") }),
  chart("retention", "Went inactive and resurrected by week", "Weekly counts of accounts going inactive and coming back.", { keywords: ["churn chart"] }),
  chart("retention", "Usage per retained user", "A retained user is an account at least 28 days old with an active day in the week. The line is their feature uses that week, over how many they are.", { keywords: ["engagement"] }),
  section("retention", "Uninstalls", "The uninstall rate, the reasons people gave and the newest notes.", { keywords: ["removals", "goodbye"] }),
  tile("retention", "Uninstall rate", "Removals in the range over installs in place at its start. A floor: Chrome does not always open the goodbye page.", { keywords: ["removal rate"], value: v("retention", "summary.uninstalls.rate", "percent") }),
  tile("retention", "Gave a reason", "Removals that came with a reason."),
  chart("retention", "Uninstall rate by week", "Removals in a week over installs in place at its start.", { keywords: ["uninstall chart"] }),
  chart("retention", "Why people removed Coere", "Uninstall reasons, ranked.", { keywords: ["reasons", "goodbye reasons"] }),
  table("retention", "Newest notes", "The 20 newest notes from the goodbye page, kept 12 months. They name no install and no account.", { keywords: ["feedback", "uninstall notes"] }),

  // Custom
  page("custom", "Personal invite links: make one, copy it, revoke it, see opens and redemptions.", ["invites", "invite links", "personal links"]),
  setting("custom", "New invite", "Make a personal invite link with plan, duration, ceiling and expiry.", { keywords: ["make invite", "create invite", "invite link"] }),
  table("custom", "Invites", "Every invite, newest first. Green once the link was opened, red before, grey when it expired or was revoked. Joined means an account holds it. Press a row for its details.", { keywords: ["invite list", "revoke invite"] }),

  // Requests: /admin/inbox, /admin/access, /admin/hiring
  page("inbox", "Messages from the site's Contact form: read them, reply by email, mark replied or archive.", ["contact", "messages", "contact us", "support", "requests"]),
  table("inbox", "Contact requests", "Each message with who sent it, its topic and status. Open hides the archived.", { keywords: ["contact list", "messages", "reply"] }),
  page("access", "Requests for access to Coere while it is invite only: approve to send a personal Coere Premium invite, or decline.", ["request access", "waitlist", "approve", "invite only", "early access"]),
  setting("access", "Decide", "Approve or decline the picked requests. An approval makes a personal invite on Custom and emails its link.", { keywords: ["approve access", "decline access", "send invite"] }),
  table("access", "Access requests", "Each request with its status, when it came and when it was decided.", { keywords: ["access list", "pending requests"] }),
  page("hiring", "Job applications for Software Engineer Intern and Marketing Officer, with resumes, status and the team's notes.", ["careers", "jobs", "applications", "resumes", "candidates", "recruiting"]),
  table("hiring", "Applications", "Each application with its role, status and resume. Kept 12 months.", { keywords: ["candidates", "resume", "cv"] }),

  // Spending
  page("subscriptions", "Each account's use of its monthly limit, what it costs and what it paid, the plans and their prices, and payments.", ["billing", "revenue", "payments", "plans", "usage bar", "mrr"]),
  tile("subscriptions", "Revenue this month", "Payments this UTC month, refunds taken off. Billing is not on yet, so it reads $0.", { keywords: ["money in", "income"] }),
  tile("subscriptions", "Monthly recurring revenue", "What the active subscriptions bring in a month. A yearly price counts a twelfth.", { keywords: ["mrr"] }),
  tile("subscriptions", "Paying accounts", "Accounts that ever made a payment.", { keywords: ["customers", "paid users"] }),
  tile("subscriptions", "Near the limit", "Accounts that used 80% or more of their monthly limit this month, but not all of it.", { keywords: ["almost at limit"] }),
  tile("subscriptions", "At the limit", "Accounts whose AI use this month reached their monthly limit, so it is paused.", { keywords: ["paused", "limit reached"] }),
  tile("users", "Paid this month", "What every account paid this UTC month, refunds taken off. Billing is not on yet, so it reads $0.", { keywords: ["revenue", "payments"] }),
  page("spending", "AI spend by day, model, kind of call and account, and storage's cost.", ["cost", "money", "bill"]),
  tile("spending", "Spent", "AI spend over the range picked. This month is against the same days of last month, the last 30 days against the 30 before; today names yesterday's whole spend and all time its first day of spend.", { keywords: ["month spend", "spent this month", "all time spend", "cost"], value: v("cost", "spent.micros", "money") }),
  tile("spending", "Today", "AI spend since midnight UTC, with yesterday's whole spend under it. Shown beside any range but Today.", { keywords: ["spend today"], value: v("cost", "todayMicros", "money") }),
  tile("spending", "Batch share", "The share of the range's cost from calls answered through the Message Batches API, at the batch rate. For all time it covers the last 90 days, since it adds up the call log itself."),
  tile("spending", "Storage a month", "What the buckets hold now, priced at $0.021 per GB a month.", { value: v("cost", "storageMonthMicros", "money") }),
  chart("spending", "Cost per day", "AI spend over the range picked, by UTC hour, day, week or month. All models is the whole spend of each bucket, kept for deleted accounts too.", { keywords: ["spend chart", "daily cost", "cost per week", "cost per month", "cost per hour"] }),
  chart("spending", "Cost per model", "The range's spend by model.", { keywords: ["sonnet", "opus", "haiku", "models"] }),
  chart("spending", "Cost per kind of call", "The range's spend by kind of call.", { keywords: ["kinds", "batch", "messages"] }),
  table("spending", "By model in full", "Each model's requests, tokens and cost over the range.", { keywords: ["model table"] }),
  table("spending", "Top spending accounts", "The heaviest accounts by cost, tokens (input plus output) or requests.", { keywords: ["top spenders", "heavy users"] }),

  // Limits
  page("limits", "The monthly ceiling every account has, the daily limit, plan limits and accounts with their own.", ["caps", "quota", "ceiling"]),
  setting("limits", "Monthly ceiling for every account", "No account spends more than this on AI in a UTC month, first build included, whatever its plan or its own limits. Every AI call holds its largest possible cost against it first; unsaved, it is $10.", { keywords: ["ceiling", "spend cap", "monthly cap"], value: v("limits", "ceiling.micros", "money") }),
  setting("limits", "Daily limit for everyone", "One daily limit on every plan, per UTC day; blank is off. It applies after an account's free first build, and an account's own daily limit stays.", { keywords: ["daily cap"] }),
  table("limits", "Accounts with their own limits", "An account's own value, set on its page under Users, overrides its plan's. Clear all puts those accounts back on their plan.", { keywords: ["overrides"] }),
  setting("limits", "Plan limits", "Until the free first build finishes, the first build allowance stands in for the monthly and daily limits; the lifetime limit always applies. People never see a limit: the extension shows its usual limit message.", { keywords: ["plans", "free plan", "plus plan", "premium plan"] }),

  // Security
  page("security", "The security log, blocks, addresses, lifts and sign ins.", ["safety", "abuse", "attacks"]),
  tile("security", "Sign ins", "Successful sign ins in the window.", { value: v("security", "counts.sign_in", "count") }),
  tile("security", "Failed sign ins", "Failed sign ins in the window.", { value: v("security", "counts.sign_in_failed", "count") }),
  tile("security", "Rate limit hits", "Requests stopped by a rate limit.", { value: v("security", "counts.rate_limited", "count") }),
  tile("security", "Scanner probes", "Requests for paths scanners try.", { value: v("security", "counts.scanner_probe", "count") }),
  tile("security", "Suspicious requests", "Requests that looked like an attack.", { value: v("security", "counts.suspicious_request", "count") }),
  tile("security", "Blocked requests", "Requests refused by a block.", { value: v("security", "counts.blocked_request", "count") }),
  tile("security", "Addresses blocked", "Addresses or networks blocked in the window.", { value: v("security", "counts.ip_blocked", "count") }),
  tile("security", "Refused tokens", "Device tokens the site refused.", { value: v("security", "counts.token_rejected", "count") }),
  tile("security", "Revoked devices", "Devices disconnected.", { value: v("security", "counts.device_revoked", "count") }),
  tile("security", "Connect refusals", "Connect attempts the site refused.", { value: v("security", "counts.connect_refused", "count") }),
  tile("security", "Spend limit hits", "AI calls stopped by a spend limit.", { value: v("security", "counts.usage_limited", "count") }),
  tile("security", "Deleted accounts", "Accounts deleted in the window.", { value: v("security", "counts.account_deleted", "count") }),
  tile("security", "Failed admin sign ins", "Failed sign ins to this panel.", { value: v("security", "counts.admin_sign_in_failed", "count") }),
  tile("security", "Admin memory views", "Times an admin opened someone's memory.", { value: v("security", "counts.admin_viewed_memory", "count") }),
  tile("security", "Cloud rate limit hits", "Thin v4 cloud calls stopped by a shared limit or a lane at the front door.", { keywords: ["cloud limit", "cloud_rate_limited", "429"], value: v("security", "counts.cloud_rate_limited", "count") }),
  tile("security", "Bulk chat reads", "Times one account's saved chat reads passed 2,000 in a day, or every account's passed 50,000. Reads are never refused.", { keywords: ["scrape", "bulk read", "cloud_bulk_read", "unusual reads"], value: v("security", "counts.cloud_bulk_read", "count") }),
  tile("security", "New frame session addresses", "A device opened a second frame session from an address none of its live sessions came from. A copied device token looks like this.", { keywords: ["frame_session", "stolen token", "coere_app"], value: v("security", "counts.frame_session", "count") }),
  tile("security", "Rules refused", "Extensions that refused a site rules document: a bad signature, an unknown key, an older seq or a bad shape. From their error reports.", { keywords: ["rules_refused", "signature", "rollback", "remote rules"], value: v("security", "counts.rules_refused", "count") }),
  table("security", "Blocked addresses", "Live address and network blocks. A block reaches every server within about 30 seconds and cannot cover your own address.", { keywords: ["blocks", "ip blocks", "unblock"] }),
  setting("security", "Block an address", "Block an address or a network from the whole site.", { keywords: ["block ip", "ban ip", "block network"] }),
  table("security", "Addresses, last 30 days", "The last 30 days' addresses, most suspicious first. Addresses are kept 30 days, then only as keyed hashes.", { keywords: ["ips", "ip addresses"] }),
  table("security", "Recent events", "The newest security events.", { keywords: ["security log", "events"] }),
  table("security", "Lifts", "A lift lets one device or address past the sign up limits for a while, and starts its other limits again from zero. For a shared computer or a school network.", { keywords: ["allow list"] }),
  setting("security", "Lift a device or address", "Lift a device or an address from the sign up limits.", { keywords: ["unlimit", "allow"] }),
  table("security", "Blocks that ended, last 30 days", "Blocks that expired or were lifted.", { keywords: ["past blocks"] }),
  chart("security", "Sign ins and failures", "Sign ins and failures by day.", { keywords: ["login chart"] }),
  table("security", "Your recent memory views", "The memories you opened lately.", { keywords: ["audit"] }),

  // Email
  page("email", "Every email the site sends, codes and campaigns, with each status; the HTML templates and their image bank; sending a template to a list; and the sending setup.", ["mail", "resend", "deliverability", "campaigns", "newsletter", "outreach"]),
  tile("email", "Emails", "Emails sent in the window.", { value: v("email", "totals.all", "count") }),
  tile("email", "Delivered", "Emails Resend reported as delivered. Needs the bounce webhook.", { value: v("email", "totals.delivered", "count") }),
  tile("email", "On the way", "Emails not delivered yet.", { value: v("email", "totals.onTheWay", "count") }),
  tile("email", "Bounced", "Emails that bounced.", { keywords: ["bounces"], value: v("email", "totals.bounced", "count") }),
  tile("email", "Not sent", "Emails that failed to send.", { keywords: ["failed emails"], value: v("email", "totals.failed", "count") }),
  tile("email", "Delivered share", "Delivered over sent."),
  chart("email", "Emails by day", "Emails sent by day.", { keywords: ["email chart"] }),
  table("email", "By kind", "Emails by kind with delivered and problem counts.", { keywords: ["email kinds"] }),
  table("email", "Outbound", "Every email the site sent, codes and campaigns: when, to whom (masked until clicked), the subject, and each status with its time. Filter by kind, status and campaign, or search.", { keywords: ["email log", "bounces", "opens", "clicks", "messages", "sent emails"] }),
  section("email", "Campaigns", "Each campaign's totals: sent, delivered, opened, clicked, bounced, marked as spam and unsubscribed, as shares of the emails sent. Opens are approximate.", { keywords: ["open rate", "click rate", "campaign stats"] }),
  section("email", "Templates", "The HTML email editor: name, subject, preheader, the HTML beside a live preview at desktop and phone width, in light and dark, and a check copy to yourself.", { anchor: "email-tab-templates", keywords: ["email template", "html email", "editor", "drafter"] }),
  section("email", "Email image bank", "The images an email may use, served from www.coere.ai/email, with Copy URL and Insert. On the Templates tab.", { anchor: "email-template-tools", id: "email.image-bank", keywords: ["logo", "banner", "images", "pictures"] }),
  action("email", "Copy prompt for your AI", "A full prompt to have your own AI write an email for Coere, with the rules, colours, variables and image bank. On the Templates tab.", "email-template-tools", { id: "email.ai-prompt", keywords: ["chatgpt", "claude", "prompt", "write email"] }),
  section("email", "Send", "Send a template to the waitlist, all accounts, a plan, invited people or a pasted list, with the count, the exclusions and a confirmation.", { anchor: "email-tab-send", keywords: ["send campaign", "email the waitlist", "mass email", "broadcast"] }),
  setting("email", "Postal address", "The postal address every campaign email carries, as the law asks.", { keywords: ["can-spam", "footer", "address"] }),
  section("email", "Resend settings", "What to turn on in Resend for opens and clicks.", { keywords: ["open tracking", "click tracking", "webhook"] }),
  section("email", "Sending domains", "The domains the site sends from and their status.", { keywords: ["dns", "domain"] }),
  setting("email", "Send a check email", "Send a check email to see delivery work.", { keywords: ["test email"] }),

  // Launch
  page("launch", "The launch countdowns on /install and /try-teams.", ["countdown", "release"]),
  setting("launch", "Coere Connect countdown", "The moment Connect opens and whether /install shows the timer.", { anchor: "section-launch-connect", keywords: ["connect launch", "install page"] }),
  setting("launch", "Coere Teams countdown", "The moment Teams opens and whether /try-teams shows the timer.", { anchor: "section-launch-teams", keywords: ["teams launch"] }),

  // Database
  page("database", "The map of every table, a browser to read and edit rows, tables by size with Row Level Security, storage buckets and the largest folders.", ["postgres", "supabase", "tables", "schema"]),
  section("database", "Map", "Every table PostgREST exposes as a card with its columns and types, and a line from each foreign key to the column it points at. Click a table to light its links.", { keywords: ["schema", "visualizer", "diagram", "erd", "relations", "foreign keys", "database map"] }),
  table("database", "Table browser", "Read any table 50 rows a page, sort and filter, and edit, add or delete rows with Read only off. Hidden columns never leave the server.", { keywords: ["rows", "edit rows", "delete rows", "table editor", "records"] }),
  ...Object.entries(KNOWN_TABLES).map(([name, t]) =>
    table("database", name, `${areaLabel(t.area)}. ${t.about}`, { anchor: tableAnchor(name), id: `database.table-${name}`, keywords: [name.replace(/_/g, " "), "table", areaLabel(t.area).toLowerCase()] }),
  ),
  tile("database", "Database size", "Bytes the tables hold."),
  tile("database", "Tables", "How many tables there are."),
  tile("database", "Rows, estimated", "Rows across every table, estimated."),
  tile("database", "Storage", "Bytes held in storage buckets."),
  table("database", "Tables", "Each table with rows, size, Row Level Security and policies, under Sizes and Row Level Security. Rows are Postgres's own estimates, refreshed when it analyzes a table.", { keywords: ["rls", "policies", "sizes"] }),
  table("database", "Storage buckets", "Each bucket with files and size."),
  table("database", "Largest folders in memory", "The memory bucket's largest folders.", { keywords: ["folders"] }),

  // Dev
  page("dev", "Errors, promise rejections and console warnings from browsers on coere.ai and in Coere's own extension pages, grouped by fault, to resolve; and on the Builds tab, thin v4's memory builds with their steps and failure classes.", ["errors", "bugs", "console", "warnings", "exceptions", "crashes", "logs", "debug", "builds"]),
  tile("dev", "Errors today", "Uncaught errors, unhandled promise rejections and console errors reported since midnight UTC, with repeats.", { keywords: ["exceptions today", "crashes"] }),
  tile("dev", "Warnings today", "Console warnings reported since midnight UTC, with repeats.", { keywords: ["console warn"] }),
  tile("dev", "Signed in / anonymous", "Today's reports from browsers signed in to an account, and from visitors who were not.", { keywords: ["users vs anonymous", "who"] }),
  tile("dev", "Open groups", "Faults not yet resolved. A resolved fault reported again opens by itself and says Came back.", { keywords: ["unresolved", "open errors"] }),
  section("dev", "Errors and warnings", "One line a fault, grouped by its fingerprint: the message with numbers and quoted values set aside, and the top frame. Group same errors off lists every report. Kept 30 days.", { keywords: ["group same errors", "fingerprint", "stack", "resolve", "reopen", "came back", "copy all", "download", "export json", "txt"] }),
  section("dev", "Builds", "Thin v4's memory builds on coere.ai, one line a run: the account, kind, state, chats, memories added, cost, steps and failure classes. Red when a run cost money and saved no memory. Never chat or memory text.", { anchor: "dev-tab-builds", keywords: ["build runs", "memory builds", "build_runs", "build_steps", "build_events", "saved nothing", "no memories", "max_tokens", "failed builds", "steps", "events", "thin v4", "cloud builds"] }),
  tile("dev", "Builds", "Memory builds started on coere.ai in the range, first builds and updates.", { keywords: ["runs", "build count"], value: v("builds", "summary.runs", "count") }),
  tile("dev", "Build cost", "What the builds started in the range cost in AI calls, from build_runs.", { keywords: ["build spend", "memory build cost"], value: v("builds", "summary.costMicros", "money") }),
  tile("dev", "Memories saved", "Memories the builds started in the range added.", { keywords: ["memories added"], value: v("builds", "summary.memories", "count") }),
  tile("dev", "Cost and saved nothing", "Ended builds in the range that cost money and added no memory. Each is red in the list, and Saved nothing shows only them.", { keywords: ["wasted builds", "zero memories", "saved nothing", "empty builds"], value: v("builds", "summary.costlyEmpty", "count") }),
  section("dev", "Runs", "One line a build, newest first. Open a line for its facts, its events grouped by job, stage, class and stop reason with output tokens, and its steps. The ... menu has Only this account, Open the account and Copy.", { keywords: ["build list", "run detail", "stop reason", "output tokens", "only this account"] }),

  // Actions
  action("security", "Block an address", "Opens the block form on Security.", "section-block-an-address", { keywords: ["block ip", "ban"], id: "security.action-block-an-address" }),
  action("custom", "Make an invite", "Opens the new invite form on Custom.", "section-new-invite", { keywords: ["create invite", "invite link", "new invite"] }),
  action("access", "Approve access", "Opens the access requests to approve.", "section-decide", { keywords: ["approve request", "let someone in", "grant access"] }),
  action("limits", "Change the monthly ceiling", "Opens the monthly ceiling on Limits.", "section-monthly-ceiling-for-every-account", { keywords: ["set ceiling", "spend cap"] }),
  action("growth", "Void a referral", "Opens the referral list on Growth.", "section-referrals", { keywords: ["void referral", "restore referral"] }),
  { ...action("statistics", "Export everything as PDF", "Downloads every figure every admin page shows for the last 30 days, every table in full with the definitions, as a PDF of text. Export on Statistics picks another range; the terminal has export all pdf.", null, { keywords: ["export", "export everything", "export all", "pdf", "download", "report", "all metrics", "raw data"] }), download: "/api/admin/export?format=pdf&page=all&range=30d" },
  { ...action("statistics", "Export everything as a spreadsheet", "Downloads every figure every admin page shows for the last 30 days as an .xlsx, one sheet a table, with the definitions. Export on Statistics picks another range; the terminal has export all xlsx.", null, { keywords: ["export", "export everything", "export all", "xlsx", "spreadsheet", "excel", "download", "raw data"] }), download: "/api/admin/export?format=xlsx&page=all&range=30d" },
  action("statistics", "Export this page", "Downloads one page's figures in full for its range, from Export on Statistics, Growth or Retention.", null, { keywords: ["export page", "pdf", "spreadsheet", "download"] }),
  action("statistics", "Open terminal", "Opens the admin terminal (t).", null, { keywords: ["shell", "console", "command line"], tool: "terminal" }),
  action("statistics", "Quick security", "Finds an account or address to block (s).", null, { keywords: ["find and block", "lookup"], tool: "security" }),
  action("statistics", "Ask the assistant", "Opens the AI assistant (Cmd+U).", null, { keywords: ["ai", "chat", "help", "claude"], tool: "assistant" }),
  action("statistics", "Show the keys", "Lists the keyboard shortcuts (?).", null, { keywords: ["shortcuts", "hotkeys", "help"], tool: "keys" }),
];

/** An entry's definition by id, for a label the shared parts cannot find by anchor. */
export function definitionOf(id: string): string | undefined {
  return REGISTRY.find((e) => e.id === id)?.definition;
}

/** An entry by id. */
export function entryById(id: string): RegistryEntry | undefined {
  return REGISTRY.find((e) => e.id === id);
}

/** The href that opens an entry: its page, with the anchor as the hash. */
export function hrefFor(e: Pick<RegistryEntry, "path" | "anchor">): string {
  return e.anchor ? `${e.path}#${e.anchor}` : e.path;
}

/** An entry by its href, so a link the assistant wrote finds its label. */
export function entryByHref(href: string): RegistryEntry | undefined {
  const [path, anchor = null] = href.split("#");
  return REGISTRY.find((e) => e.kind !== "action" && e.path === path && e.anchor === anchor);
}

/** Reads a dotted path into an answer. `.length` counts a list. */
export function readPath(data: unknown, path: string): unknown {
  let at: unknown = data;
  for (const part of path.split(".")) {
    if (at === null || at === undefined) return undefined;
    if (part === "length" && Array.isArray(at)) return at.length;
    at = (at as Record<string, unknown>)[part];
  }
  return at;
}

const compactNum = (n: number): string => {
  if (Math.abs(n) < 1000) return Math.round(n).toLocaleString("en-US");
  const units: Array<[number, string]> = [[1e9, "B"], [1e6, "M"], [1e3, "K"]];
  const [div, unit] = units.find(([d]) => Math.abs(n) >= d)!;
  const short = Math.abs(n) / div;
  return `${n < 0 ? "-" : ""}${short >= 100 ? Math.round(short) : Math.round(short * 10) / 10}${unit}`;
};

/** A live figure as the page writes it, or null when there is none yet. */
export function formatValue(raw: unknown, format: ValueFormat): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  switch (format) {
    case "count":
      return compactNum(n);
    case "money": {
      const usd = n / 1_000_000;
      if (usd > 0 && usd < 0.01) return "under $0.01";
      return `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    case "percent":
      return `${Math.round(n * 1000) / 10}%`;
    case "signed": {
      const p = Math.round(n * 1000) / 10;
      return `${p > 0 ? "+" : ""}${p}%`;
    }
    case "bytes": {
      const units = ["B", "KB", "MB", "GB", "TB"];
      let i = 0;
      let x = n;
      while (x >= 1024 && i < units.length - 1) {
        x /= 1024;
        i++;
      }
      return `${i === 0 ? Math.round(x) : Math.round(x * 10) / 10} ${units[i]}`;
    }
    case "seconds":
      return `${compactNum(n / 3600)} h`;
    case "hours":
      return n < 1 ? `${Math.round(n * 60)} min` : n < 48 ? `${Math.round(n * 10) / 10} h` : `${Math.round(n / 24)} days`;
    case "days":
      return `${Math.round(n)} days`;
    case "ratio":
      return `${Math.round(n * 100) / 100}`;
  }
}
