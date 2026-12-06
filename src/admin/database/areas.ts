/**
 * The parts of the product each table belongs to, for the map's groups and
 * Spotlight's words, and every table the migrations make with a few words
 * on what it holds. The registry builds one Spotlight entry per table from
 * this list, and a test holds it to supabase/schema.sql, so a new table
 * cannot be missed. Pure and client safe.
 */

export type AreaId = "accounts" | "usage" | "activity" | "security" | "email" | "requests" | "organizations" | "memory" | "settings" | "other";

export const AREAS: readonly { id: AreaId; label: string }[] = [
  { id: "accounts", label: "Accounts and auth" },
  { id: "usage", label: "Usage and spend" },
  { id: "activity", label: "Activity and growth" },
  { id: "security", label: "Security" },
  { id: "email", label: "Email" },
  { id: "requests", label: "Requests" },
  { id: "organizations", label: "Organizations" },
  { id: "memory", label: "Memory" },
  { id: "settings", label: "Settings" },
  { id: "other", label: "Other" },
];

export const areaLabel = (id: AreaId): string => AREAS.find((a) => a.id === id)?.label ?? "Other";

/** Every table in the public schema: its area and what it holds. */
export const KNOWN_TABLES: Record<string, { area: AreaId; about: string }> = {
  profiles: { area: "accounts", about: "One row per account: plan, status, limits and settings." },
  devices: { area: "accounts", about: "Each connected Coere browser of an account." },
  device_codes: { area: "accounts", about: "Short lived connect codes a browser trades for a token." },
  device_sign_ups: { area: "accounts", about: "Live accounts made from each browser, for the accounts per browser limit." },
  device_sign_up_accounts: { area: "accounts", about: "Which account each browser made, so deleting it frees the place." },
  google_sign_up_passes: { area: "accounts", about: "Short passes the site writes before a Google sign up, so the hook lets it in." },
  trusted_devices: { area: "accounts", about: "Browsers that passed an email code, so sign in skips it." },
  auth_codes: { area: "accounts", about: "Email codes for sign up, sign in and resets, kept as hashes." },
  user_settings: { area: "accounts", about: "Each account's extension settings, synced." },
  subscriptions: { area: "usage", about: "Each account's paid plan: status, price and dates." },
  payments: { area: "usage", about: "Every charge and refund, in micro dollars." },
  usage_events: { area: "usage", about: "One row per AI call: model, tokens, cost and status." },
  usage_daily: { area: "usage", about: "AI use per account per day." },
  usage_monthly: { area: "usage", about: "AI use per account per month." },
  usage_model_daily: { area: "usage", about: "AI use per model per day." },
  ai_hourly: { area: "usage", about: "AI use per model per hour." },
  ai_batches: { area: "usage", about: "Batched AI requests and what they reserved." },
  spend_holds: { area: "usage", about: "Money held while an AI call runs." },
  first_build_daily: { area: "usage", about: "What first memory builds cost each day." },
  daily_totals: { area: "usage", about: "The product's totals by day." },
  user_totals: { area: "usage", about: "Each account's running totals." },
  call_replay: { area: "usage", about: "Replays of AI calls a browser retried, sealed." },
  cloud_call_replay: { area: "usage", about: "Replays of AI calls a cloud build retried, sealed, kept per account." },
  app_events: { area: "activity", about: "Events the extension counts: saves, sends and imports." },
  active_counts: { area: "activity", about: "Active accounts by day, week and month." },
  activity_daily: { area: "activity", about: "Product activity by day, kind and AI site." },
  activity_daily_user: { area: "activity", about: "Product activity per account per day." },
  activity_hourly: { area: "activity", about: "Product activity by hour." },
  activity_measure_daily: { area: "activity", about: "Timings and sizes of saves, builds and imports by day." },
  activity_measure_user_day: { area: "activity", about: "Measured runs per account per day." },
  activity_user_hours: { area: "activity", about: "When each account is active, by weekday and hour." },
  growth_active_days: { area: "activity", about: "Days each account was active, for retention." },
  growth_credit_ledger: { area: "activity", about: "Referral credit given and taken back, in micro dollars." },
  growth_events: { area: "activity", about: "Invite and referral opens, redemptions and failures." },
  growth_installs: { area: "activity", about: "Extension installs, removals and the reasons given." },
  growth_invite_holds: { area: "activity", about: "Invite uses held while an account is made." },
  growth_invite_redemptions: { area: "activity", about: "Who used each invite, and when." },
  growth_invites: { area: "activity", about: "Personal invite links from the Custom page." },
  growth_plan_grants: { area: "activity", about: "Free plans given by invites or admins." },
  growth_referral_codes: { area: "activity", about: "Each account's referral code." },
  growth_referrals: { area: "activity", about: "Who referred whom, and the reward's state." },
  growth_signups: { area: "activity", about: "How each account came: source, invite, referral and utm." },
  growth_upkeep_state: { area: "activity", about: "When the growth upkeep last ran." },
  site_visits: { area: "activity", about: "Site visits for Analytics, without personal data." },
  site_events: { area: "activity", about: "Clicks and links off the site." },
  site_section_views: { area: "activity", about: "How long each section of a page was read." },
  security_events: { area: "security", about: "The security log." },
  security_event_kinds: { area: "security", about: "Every kind the security log takes." },
  security_lifts: { area: "security", about: "Lifts from the sign up limits." },
  security_secret: { area: "security", about: "The secret the automatic block keys are made with." },
  security_upkeep: { area: "security", about: "When old addresses were last forgotten." },
  ip_blocks: { area: "security", about: "Blocked addresses and networks." },
  rate_limits: { area: "security", about: "The shared rate limiter's windows." },
  sign_up_attempts: { area: "security", about: "Sign up attempts per address." },
  email_log: { area: "email", about: "Every email the site sent, with its status." },
  email_templates: { area: "email", about: "The admin's HTML email templates." },
  email_campaigns: { area: "email", about: "Each send of a template to a list." },
  email_campaign_recipients: { area: "email", about: "One row per address of a campaign." },
  email_suppressions: { area: "email", about: "Addresses that get no campaign mail." },
  contact_requests: { area: "requests", about: "What the Contact form sent." },
  access_requests: { area: "requests", about: "Request access, and who decided." },
  job_applications: { area: "requests", about: "Applications from the careers page." },
  requests_upkeep_state: { area: "requests", about: "When the requests upkeep last ran." },
  developer_waitlist: { area: "requests", about: "The developer waitlist." },
  product_interest: { area: "requests", about: "The Coere Connect and Teams interest lists." },
  organizations: { area: "organizations", about: "Each organization: name, plan and sharing." },
  org_members: { area: "organizations", about: "Who belongs to each organization, and their role." },
  org_invites: { area: "organizations", about: "Invites to join an organization." },
  org_totals: { area: "organizations", about: "Each organization's running totals." },
  memory_files: { area: "memory", about: "Each account's backed up memory file and its counts." },
  org_memory: { area: "memory", about: "Each organization's shared graph and its counts." },
  memory_stores: { area: "memory", about: "Each account's live memory file on the cloud, by version." },
  account_leases: { area: "memory", about: "Which build step holds each account, fenced so only one writes." },
  build_runs: { area: "memory", about: "Each memory build on the cloud: state, counts and cost." },
  build_steps: { area: "memory", about: "The timed steps a build ran in, with their calls and cost." },
  build_events: { area: "memory", about: "Why build jobs failed, by class and stage, with no text. Kept 30 days." },
  build_live_events: { area: "memory", about: "The live view's rows of a running build, read by the Memory page. Kept a day." },
  memory_page_calls: { area: "memory", about: "Memory writes from a page that wait for the running build step. Kept a day." },
  chat_libraries: { area: "memory", about: "Each account's saved chats counter, count and bytes." },
  chats: { area: "memory", about: "One row per chat saved to coere.ai, with where its body is." },
  chat_chunks: { area: "memory", about: "The text pieces of each saved chat, for search." },
  chat_projects: { area: "memory", about: "The projects saved chats belong to on each AI." },
  chat_tombstones: { area: "memory", about: "Chats the person deleted, as hashes, so they are not saved again." },
  cloud_context_receipts: { area: "memory", about: "What each context answer offered, as ids and hashes, kept 10 minutes for its send." },
  cloud_context_sends: { area: "memory", about: "Sends that came while a build ran, recorded once it lets go. Kept a day." },
  app_tickets: { area: "accounts", about: "One time tickets that sign an extension frame in." },
  app_sessions: { area: "accounts", about: "Signed in extension frames, ended when the browser is revoked." },
  site_settings: { area: "settings", about: "Site wide settings, such as the monthly ceiling." },
  plans: { area: "settings", about: "The plans and their limits." },
  dev_error_groups: { area: "other", about: "Browser errors grouped by fault, open or resolved, for the Dev page." },
  dev_error_events: { area: "other", about: "Each browser error, rejection or warning, scrubbed and kept 30 days." },
};

/** A table's area, by name for tables made later. */
export function areaOf(name: string): AreaId {
  const known = KNOWN_TABLES[name];
  if (known) return known.area;
  const prefix: Array<[string, AreaId]> = [
    ["usage_", "usage"],
    ["ai_", "usage"],
    ["activity_", "activity"],
    ["growth_", "activity"],
    ["site_", "activity"],
    ["security_", "security"],
    ["email_", "email"],
    ["org_", "organizations"],
    ["memory_", "memory"],
    ["device", "accounts"],
    ["auth_", "accounts"],
  ];
  return prefix.find(([p]) => name.startsWith(p))?.[1] ?? "other";
}

/** The DOM id of a table's row in the browser's list, the anchor Spotlight jumps to. */
export function tableAnchor(name: string): string {
  return `table-${name.replace(/_/g, "-")}`;
}
