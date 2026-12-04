/**
 * What every admin figure means, in one place (docs/admin.md 8). The pages
 * keep their words short and show a figure's definition when its label is
 * hovered or focused; the exports end with the same list; the spotlight
 * search indexes it. A plain exported array with stable ids: add to it, do
 * not rename an id. `section` is the anchor on the page, so
 * `/admin/<page>#<section>` opens where the figure is.
 *
 * Each definition is one or two short sentences.
 */

export type MetricPage =
  | "statistics"
  | "analytics"
  | "users"
  | "organizations"
  | "interested"
  | "growth"
  | "retention"
  | "spending"
  | "limits"
  | "security"
  | "email"
  | "launch";

export interface MetricDefinition {
  /** Stable, `page.name`. */
  id: string;
  label: string;
  page: MetricPage;
  /** The anchor on the page. */
  section: string;
  definition: string;
}

export const METRIC_DEFINITIONS: readonly MetricDefinition[] = [
  // Statistics ---------------------------------------------------------------------------------
  { id: "statistics.accounts", label: "Accounts", page: "statistics", section: "totals", definition: "Every account as of now. The line under it counts the ones that share usage statistics." },
  { id: "statistics.active-today", label: "Active today", page: "statistics", section: "totals", definition: "Accounts whose Coere reached coere.ai since midnight UTC. A browser left open also counts." },
  { id: "statistics.active-7d", label: "Active in 7 days", page: "statistics", section: "totals", definition: "Accounts whose Coere reached coere.ai in the last 7 days. A browser left open also counts." },
  { id: "statistics.active-30d", label: "Active in 30 days", page: "statistics", section: "totals", definition: "Accounts whose Coere reached coere.ai in the last 30 days. A browser left open also counts." },
  { id: "statistics.sign-ups", label: "Confirmed sign ups", page: "statistics", section: "totals", definition: "Accounts made and confirmed in the range, against the range before." },
  { id: "statistics.chats-saved", label: "Chats saved", page: "statistics", section: "totals", definition: "Chats saved into Coere in the range, against the range before. Counted only while a person shares usage statistics." },
  { id: "statistics.memory-sent", label: "Memory sent", page: "statistics", section: "totals", definition: "Times memory was sent into a chat in the range. Counted only while a person shares usage statistics." },
  { id: "statistics.tokens-moved", label: "Tokens moved", page: "statistics", section: "totals", definition: "Tokens of memory sent into chats in the range. Counted only while a person shares usage statistics." },
  { id: "statistics.ai-tokens", label: "AI tokens", page: "statistics", section: "totals", definition: "Input and output tokens of Coere's own AI calls in the range. Counts everyone." },
  { id: "statistics.ai-spend", label: "AI spend", page: "statistics", section: "totals", definition: "What Coere's own AI calls cost in the range. Counts everyone." },
  { id: "statistics.year", label: "The last year", page: "statistics", section: "year", definition: "One square a UTC day. Brighter is more, in four steps that each hold about a quarter of the days with any." },
  { id: "statistics.peak", label: "Peak times", page: "statistics", section: "peak", definition: "An average hour over the range in the chosen time zone. An account counts once in each hour it was active." },
  { id: "statistics.memories", label: "Memories", page: "statistics", section: "holdings", definition: "Memories the product holds now, across every backup." },
  { id: "statistics.chats-in-memory", label: "Chats in memory", page: "statistics", section: "holdings", definition: "Chats the stored memories came from, as of now." },
  { id: "statistics.storage", label: "Storage", page: "statistics", section: "holdings", definition: "What the storage buckets hold now." },
  { id: "statistics.tokens-saved", label: "Tokens saved", page: "statistics", section: "holdings", definition: "All time. The original context tokens minus the tokens sent, floored at 0, for each context import." },
  { id: "statistics.context-imports", label: "Context imports", page: "statistics", section: "holdings", definition: "All time count of memory sent into a chat as context." },
  { id: "statistics.transfers", label: "Transfers", page: "statistics", section: "holdings", definition: "All time count of chats moved from one AI to another." },
  { id: "statistics.extractions", label: "Extractions", page: "statistics", section: "holdings", definition: "All time count of Extract all runs." },
  { id: "statistics.downloads", label: "Download CSV", page: "statistics", section: "downloads", definition: "The product's numbers only, never a row per person." },

  // Analytics ----------------------------------------------------------------------------------
  { id: "analytics.total-views", label: "Total views", page: "analytics", section: "totals", definition: "Every page view the site counted, all time, from browsers that accepted cookies." },
  { id: "analytics.unique-visitors", label: "Unique visitors", page: "analytics", section: "totals", definition: "Browsers counted once each in the range, from browsers that accepted cookies." },
  { id: "analytics.average-time", label: "Average time", page: "analytics", section: "totals", definition: "The mean time a view had the tab in front. One tab left open moves it." },
  { id: "analytics.scroll-depth", label: "Scroll depth", page: "analytics", section: "totals", definition: "The mean deepest point a view scrolled to, as a share of the page." },
  { id: "analytics.conversion-rate", label: "Conversion rate", page: "analytics", section: "totals", definition: "Views that opened a primary call to action, over all views." },

  // Users and organizations --------------------------------------------------------------------
  { id: "users.accounts", label: "Accounts", page: "users", section: "accounts", definition: "Every account as of now." },
  { id: "users.suspended", label: "Suspended", page: "users", section: "accounts", definition: "Accounts an admin suspended. Every request from them is refused." },
  { id: "users.live-devices", label: "Live devices", page: "users", section: "accounts", definition: "Connected Coere browsers that are not revoked." },
  { id: "users.cost-this-month", label: "Cost this month", page: "users", section: "accounts", definition: "AI spend this UTC month across every account." },
  { id: "users.limits", label: "Dollar limits", page: "users", section: "limits", definition: "A blank field follows the plan. Until the free first build finishes, the first build allowance applies in place of the monthly and daily limits; after it, the month counts only spend after the build." },
  { id: "users.set-password", label: "Set a new password", page: "users", section: "password", definition: "For a person who wrote to the contact email. Nothing is emailed; Coere browsers stay connected until Revoke every device." },
  { id: "organizations.members", label: "Members", page: "organizations", section: "members", definition: "People in the organization, admins included." },

  // Growth -------------------------------------------------------------------------------------
  { id: "growth.users", label: "Users", page: "growth", section: "users", definition: "Accounts at the end of the range. Deleted accounts are left out." },
  { id: "growth.new-users", label: "New users", page: "growth", section: "users", definition: "Confirmed sign ups over the range." },
  { id: "growth.wow", label: "New users, week over week", page: "growth", section: "users", definition: "New users in the last 7 days against the 7 days before." },
  { id: "growth.base-wow", label: "User base, week over week", page: "growth", section: "users", definition: "Users now against users 7 days ago." },
  { id: "growth.mom", label: "Month over month", page: "growth", section: "users", definition: "New users last full month against the month before. The line also gives this month so far against the same days of last month." },
  { id: "growth.compound", label: "Compound monthly growth", page: "growth", section: "users", definition: "The steady monthly rate that takes the users at the end of the first full month to the users at the end of the last. Needs two full months in the range." },
  { id: "growth.activation", label: "Activation rate", page: "growth", section: "users", definition: "Accounts at least a week old that built a memory in their first week, over those accounts." },
  { id: "growth.deleted", label: "Deleted accounts", page: "growth", section: "users", definition: "Accounts deleted over the range, by the person or an admin. Users leaves them out." },
  { id: "growth.sources", label: "Sign ups by source", page: "growth", section: "sources", definition: "Invite is a sign up with an invite link, referral one with a referral link, organic the rest." },
  { id: "growth.utm", label: "Sign ups by utm source", page: "growth", section: "sources", definition: "The utm_source of the link a person came by. None means the link named no source." },
  { id: "growth.funnel", label: "Funnel", page: "growth", section: "funnel", definition: "Site visitors are browsers that accepted cookies; installs come from Coere versions that send the install ping. From step 4 on each step is a share of the one before, and steps 5 to 7 follow the accounts made in the range." },
  { id: "growth.funnel-visitors", label: "Site visitors", page: "growth", section: "funnel", definition: "Browsers that accepted cookies and opened the site in the range. Counted on their own, not as the same people as the sign ups." },
  { id: "growth.funnel-installs", label: "Installs reported", page: "growth", section: "funnel", definition: "Installs in the range from Coere versions that send the install ping. Counted on their own." },
  { id: "growth.funnel-connected", label: "Extension connected", page: "growth", section: "funnel", definition: "Accounts made in the range that connected Coere within 30 days." },
  { id: "growth.funnel-first-memory", label: "First memory built", page: "growth", section: "funnel", definition: "Accounts made in the range that built a first memory within 30 days." },
  { id: "growth.funnel-day-7", label: "Active a week later", page: "growth", section: "funnel", definition: "Accounts made in the range with an active day 7 to 13 days after sign up." },
  { id: "growth.invites-created", label: "Invites created", page: "growth", section: "invites", definition: "Personal links made on Custom over the range." },
  { id: "growth.invites-opened", label: "Invites opened", page: "growth", section: "invites", definition: "Invites opened at least once. The rate is over invites created." },
  { id: "growth.invites-redeemed", label: "Invites redeemed", page: "growth", section: "invites", definition: "Invites used to make an account. The rate is over invites opened." },
  { id: "growth.links-shared", label: "Referral links shared", page: "growth", section: "invites", definition: "People who copied their referral link." },
  { id: "growth.link-opens", label: "Referral link opens", page: "growth", section: "invites", definition: "Opens of any referral link." },
  { id: "growth.referral-sign-ups", label: "Referral sign ups", page: "growth", section: "invites", definition: "Accounts made with a referral link. Self referrals are held back and counted apart." },
  { id: "growth.qualified", label: "Qualified", page: "growth", section: "invites", definition: "Referrals whose friend verified their email, connected Coere and built a first memory within 30 days. Each pays $5 of credit." },
  { id: "growth.credit-paid", label: "Credit paid", page: "growth", section: "invites", definition: "Referral credit paid, net of voids." },
  { id: "growth.viral", label: "Viral coefficient", page: "growth", section: "invites", definition: "Referral sign ups over the users at the start of the range." },
  { id: "growth.dau", label: "DAU", page: "growth", section: "active", definition: "People with at least one feature use on the last day of the range, UTC. Counts people who share usage statistics." },
  { id: "growth.wau", label: "WAU", page: "growth", section: "active", definition: "People with at least one feature use in the 7 days to the last day." },
  { id: "growth.mau", label: "MAU", page: "growth", section: "active", definition: "People with at least one feature use in the 30 days to the last day." },
  { id: "growth.dau-mau", label: "DAU/MAU", page: "growth", section: "active", definition: "DAU over MAU: how many of the month's people come back each day." },
  { id: "growth.seen", label: "Seen", page: "growth", section: "active", definition: "Everyone whose Coere reached coere.ai, sharing or not. A browser left open also counts." },
  { id: "growth.usage", label: "Usage over time", page: "growth", section: "usage", definition: "Chats saved, memories built, context imports and transfers. Counted while a person shares usage statistics." },
  { id: "growth.ai-tokens", label: "AI tokens", page: "growth", section: "tokens", definition: "Input and output tokens of Coere's own AI calls over the range, with their cost." },
  { id: "growth.tokens-saved", label: "Tokens saved", page: "growth", section: "tokens", definition: "For each context import, the original context tokens minus the tokens sent, floored at 0." },
  { id: "growth.time-saved", label: "Time saved", page: "growth", section: "tokens", definition: "The original context read again by hand at 238 words a minute, at 0.75 words a token: tokens x 45 / 238 seconds." },
  { id: "growth.cost-per-seen", label: "Cost per seen account", page: "growth", section: "cost", definition: "The last full month's AI cost over the accounts seen in it." },
  { id: "growth.first-build-cost", label: "Average first build cost", page: "growth", section: "cost", definition: "The average AI cost of a first memory build in the range. Approximate: a reset of the first build moves it." },
  { id: "growth.cost-per-active", label: "AI cost per account", page: "growth", section: "cost", definition: "Each bucket's AI cost over the accounts seen in it, and over its active people. Active counts only people who share usage statistics, so it reads higher." },
  { id: "growth.timings", label: "Timings", page: "growth", section: "timings", definition: "Wall clock in the browser. Extract all and a memory build are timed per chat; p50 and p90 are read from 12 buckets, in a straight line inside a bucket." },
  { id: "growth.by-ai-site", label: "By AI site", page: "growth", section: "by-ai-site", definition: "Memory sent counts context imports and transfers into a chat on that site. Extract all p50 is per chat." },

  // Retention ----------------------------------------------------------------------------------
  { id: "retention.active", label: "Active", page: "retention", section: "figures", definition: "At least one feature use that UTC day. Counts people who share usage statistics." },
  { id: "retention.d1", label: "D1", page: "retention", section: "figures", definition: "Accounts in the range at least a day old that were active on day 1 after sign up. D1+ counts any day from day 1 on." },
  { id: "retention.d7", label: "D7", page: "retention", section: "figures", definition: "Accounts at least 7 days old that were active on day 7 after sign up." },
  { id: "retention.d30", label: "D30", page: "retention", section: "figures", definition: "Accounts at least 30 days old that were active on day 30 after sign up." },
  { id: "retention.install-account", label: "Installs that made an account", page: "retention", section: "figures", definition: "Installs reported in the range that went on to make an account." },
  { id: "retention.installs-kept", label: "Installs kept", page: "retention", section: "figures", definition: "Installs still in place 1, 7 or 30 days after they were made. A floor: only Coere versions that send the install ping count." },
  { id: "retention.first-memory", label: "Median time to first memory", page: "retention", section: "figures", definition: "The median time from sign up to a first memory, over new accounts in the range that built one." },
  { id: "retention.backup-on", label: "Memory backup on", page: "retention", section: "figures", definition: "Live accounts with memory backup on, as of now." },
  { id: "retention.backup-file", label: "With a backup file", page: "retention", section: "figures", definition: "Live accounts with a memory file stored, as of now." },
  { id: "retention.lifetime", label: "Average account lifetime", page: "retention", section: "figures", definition: "Sign up to last active day, over accounts gone inactive." },
  { id: "retention.age", label: "Average age of live accounts", page: "retention", section: "figures", definition: "Days since sign up, over live accounts." },
  { id: "retention.cohorts", label: "Weekly cohorts", page: "retention", section: "cohorts", definition: "Each row is the live accounts that signed up in one week (from Monday, UTC) and share usage statistics. A cell is the share with an active day in week N; week 0 is the sign up week." },
  { id: "retention.deleted", label: "Deleted", page: "retention", section: "joins", definition: "An account deleted that week, by the person or an admin." },
  { id: "retention.removed", label: "Removed Coere", page: "retention", section: "joins", definition: "An account whose last linked install was removed that week." },
  { id: "retention.went-inactive", label: "Went inactive", page: "retention", section: "joins", definition: "An account whose last active day was 30 days before a day of that week. An account can leave in more than one way, so leaves are never added up." },
  { id: "retention.churned", label: "Churned", page: "retention", section: "churn", definition: "Went inactive: no active day in the 30 days after their last." },
  { id: "retention.resurrected", label: "Resurrected", page: "retention", section: "churn", definition: "Active again after more than 30 days away." },
  { id: "retention.quick-ratio", label: "Quick ratio", page: "retention", section: "churn", definition: "Joins and resurrected over churned and deleted." },
  { id: "retention.usage-retained", label: "Usage per retained user", page: "retention", section: "usage", definition: "A retained user is an account at least 28 days old with an active day in the week. The line is their feature uses that week, over how many they are." },
  { id: "retention.uninstall-rate", label: "Uninstall rate", page: "retention", section: "uninstalls", definition: "Removals in the range over the installs in place at its start. A floor: Chrome does not always open the goodbye page." },
  { id: "retention.reasons", label: "Gave a reason", page: "retention", section: "uninstalls", definition: "Removals where the goodbye page form was sent with a reason." },
  { id: "retention.notes", label: "Newest notes", page: "retention", section: "uninstalls", definition: "The 20 newest notes from the goodbye page, kept 12 months. They name no install and no account." },
  { id: "retention.limits", label: "Limits of retention", page: "retention", section: "figures", definition: "Retention counts live accounts that share usage statistics, so cohorts read high if people who leave also delete. Days and weeks are UTC." },

  // Spending and limits ------------------------------------------------------------------------
  { id: "spending.month", label: "Spent this month", page: "spending", section: "totals", definition: "AI spend this UTC month so far, against the same days of last month." },
  { id: "spending.today", label: "Today", page: "spending", section: "totals", definition: "AI spend since midnight UTC, against yesterday." },
  { id: "spending.batch-share", label: "Batch share", page: "spending", section: "totals", definition: "The share of cost from calls answered through the Message Batches API, priced at the batch rate. For all time it covers the last 90 days." },
  { id: "spending.storage", label: "Storage a month", page: "spending", section: "totals", definition: "What the buckets hold now, priced at $0.021 per GB a month." },
  { id: "spending.all-models", label: "Cost per day", page: "spending", section: "by-day", definition: "All models is the whole spend of each UTC day, kept for deleted accounts too." },
  { id: "spending.tokens", label: "Tokens", page: "spending", section: "accounts", definition: "Input plus output tokens." },
  { id: "limits.how", label: "How limits apply", page: "limits", section: "plans", definition: "An account's own value overrides its plan's, and the first build allowance stands in for the monthly and daily limits until the free first build finishes. The daily limit is off unless set; the lifetime limit always applies, and people never see a limit." },
  { id: "limits.ceiling", label: "Monthly ceiling", page: "limits", section: "ceiling", definition: "No account spends more than this on AI in a UTC month, first build included, whatever its plan or its own limits. Every AI call holds its largest possible cost against it before it goes out." },
  { id: "limits.reached", label: "At the ceiling", page: "limits", section: "ceiling", definition: "Accounts that reached the ceiling this UTC month. An unsaved ceiling is $10." },
  { id: "limits.daily", label: "Daily limit for everyone", page: "limits", section: "daily", definition: "Sets one daily limit on every plan, per UTC day; blank is off. It applies after an account's free first build, and an account's own daily limit stays." },
  { id: "limits.overrides", label: "Accounts with their own limits", page: "limits", section: "overrides", definition: "An account's own value, set on its page under Users, overrides its plan's. Clear all puts those accounts back on their plan." },
  { id: "limits.plan", label: "Plan limits", page: "limits", section: "plans", definition: "Each plan's monthly, daily, first build and lifetime limits. When one is reached, the extension shows its usual limit message and the dashboard says AI use is paused." },

  // Security, email and launch -----------------------------------------------------------------
  { id: "security.lifts", label: "Lifts", page: "security", section: "lifts", definition: "A lift lets one device or address past the sign up limits for a while, and starts its other limits again from zero. For a shared computer or a school network." },
  { id: "security.addresses", label: "Addresses", page: "security", section: "addresses", definition: "Addresses are kept 30 days, then only as keyed hashes. Clearing cookies or changing networks can get around the sign up limits; they raise the cost." },
  { id: "security.block", label: "Block", page: "security", section: "blocks", definition: "A block reaches every server within about 30 seconds. It cannot cover your own address." },
  { id: "email.delivered", label: "Delivered", page: "email", section: "totals", definition: "Messages Resend reported as delivered. Needs the bounce webhook." },
  { id: "email.bounced", label: "Bounced", page: "email", section: "totals", definition: "Messages the receiving server refused." },
  { id: "launch.moment", label: "Launch moment", page: "launch", section: "products", definition: "Each coming soon page shows its countdown until the product is out, then says the product is here." },
];

const BY_ID = new Map(METRIC_DEFINITIONS.map((d) => [d.id, d]));

/** One figure's definition. Unknown ids answer undefined, so a label without one stays plain. */
export function definitionOf(id: string): string | undefined {
  return BY_ID.get(id)?.definition;
}

/** Where a figure lives: `/admin/<page>#<section>`. */
export function hrefOf(d: MetricDefinition): string {
  return `/admin/${d.page}#${d.section}`;
}

/** The definitions of one page, in their order here. */
export function definitionsFor(page: MetricPage): MetricDefinition[] {
  return METRIC_DEFINITIONS.filter((d) => d.page === page);
}
