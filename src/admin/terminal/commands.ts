/**
 * Every command the admin terminal knows, with its subcommands, flags and
 * usage. The parser, tab completion, `ls` and `help` all read this one
 * table, so a command is described once. Pure, so the tests pin it.
 */

import { locales } from "@/site/i18n/locales";

import { wrapWords } from "./table";

export interface FlagSpec {
  name: string;
  /** What the value is, as help prints it; absent for a switch such as --json. */
  value?: string;
  /** The values tab completion offers and the parser accepts, when the value is one of a few. */
  choices?: readonly string[];
  /** A whole number from min to max. */
  int?: { min: number; max: number };
  help: string;
}

export interface SubSpec {
  name: string;
  usage: string;
  summary: string;
  /** Positional words after the subcommand. */
  args?: { min: number; max: number };
  flags?: readonly FlagSpec[];
  /** True when it changes something, so it asks before it runs. */
  mutates?: boolean;
}

export interface CommandSpec {
  name: string;
  summary: string;
  /** Usage lines when there are no subcommands. */
  usage?: string;
  args?: { min: number; max: number };
  flags?: readonly FlagSpec[];
  subs?: readonly SubSpec[];
  /** The subcommand a bare command runs. */
  defaultSub?: string;
  /** The subcommand a command runs when its first word is not a subcommand, as `users maya` searches. */
  argSub?: string;
  mutates?: boolean;
}

const JSON_FLAG: FlagSpec = { name: "json", help: "Print the raw answer as JSON." };
const LIMIT: FlagSpec = { name: "limit", value: "n", int: { min: 1, max: 500 }, help: "Rows a page, 20 unless set." };
const PAGE: FlagSpec = { name: "page", value: "n", int: { min: 1, max: 1000 }, help: "Which page of rows to print." };
const LIST = [LIMIT, PAGE, JSON_FLAG] as const;
const DAYS: FlagSpec = { name: "days", value: "n", int: { min: 1, max: 90 }, help: "How many days back, 30 unless set." };
export const EXPORT_PAGES = ["all", "statistics", "analytics", "users", "organizations", "interested", "growth", "retention", "spending", "limits", "security", "email", "custom"] as const;
const EXPORT_PAGE: FlagSpec = { name: "page", value: "page", choices: EXPORT_PAGES, help: "One page, or all (the default)." };
const RANGE: FlagSpec = { name: "range", value: "range", choices: ["7d", "30d", "90d", "12m", "all"], help: "The time range, 30d unless set." };

export const BLOCK_FOR = ["1h", "1d", "7d", "30d", "forever"] as const;
/** The Security console's block lengths, by the words the terminal takes. */
export const BLOCK_FOR_FORM: Record<(typeof BLOCK_FOR)[number], string> = { "1h": "60", "1d": "1440", "7d": "10080", "30d": "43200", forever: "forever" };

export const REFERRAL_STATUSES = ["pending", "blocked", "qualified", "rewarded", "expired", "voided"] as const;
export const PEOPLE_SORTS = ["joined", "last_active", "spend", "chats", "tokens"] as const;
export const INTEREST_LISTS = ["developers", "connect", "teams"] as const;

export const COMMANDS: readonly CommandSpec[] = [
  { name: "ls", summary: "List every command.", usage: "ls" },
  { name: "help", summary: "Show the commands, or how to use one.", usage: "help [command]", args: { min: 0, max: 1 } },
  {
    name: "users",
    summary: "List, search, show and delete accounts.",
    defaultSub: "list",
    argSub: "search",
    subs: [
      {
        name: "list",
        usage: "users list [--sort joined|last_active|spend|chats|tokens] [--window all|30d]",
        summary: "Accounts, newest first unless sorted.",
        flags: [
          { name: "sort", value: "column", choices: PEOPLE_SORTS, help: "Sort by a column, highest first." },
          { name: "window", value: "window", choices: ["all", "30d"], help: "Count activity over all time or the last 30 days." },
          ...LIST,
        ],
      },
      { name: "search", usage: "users search <email, name, username, id or address>", summary: "Find accounts by email, name, username, id or IP address.", args: { min: 1, max: 8 }, flags: LIST },
      { name: "show", usage: "users show <email|id|username>", summary: "One account: plan, spend, devices and last address.", args: { min: 1, max: 1 }, flags: [JSON_FLAG] },
      { name: "plan", usage: "users plan <email|id|username> <plan>", summary: "Move an account to another plan.", args: { min: 2, max: 2 }, mutates: true },
      { name: "revoke-devices", usage: "users revoke-devices <email|id|username>", summary: "Disconnect every Coere browser of an account.", args: { min: 1, max: 1 }, mutates: true },
      { name: "delete", usage: "users delete <username|email|id>", summary: "Delete an account for good.", args: { min: 1, max: 1 }, mutates: true },
    ],
  },
  {
    name: "memory",
    summary: "Reset an account's memory so its first build starts over.",
    subs: [{ name: "reset", usage: "memory reset <email|id|username>", summary: "Delete its memory copy and build checkpoints. Its Coere wipes its memory and shows Start again.", args: { min: 1, max: 1 }, mutates: true }],
  },
  {
    name: "reset",
    summary: "Reset an account completely, so it starts over like a fresh install.",
    subs: [{ name: "all", usage: "reset all <email|id|username>", summary: "Delete its saved chats and memory on coere.ai and in its browser. Its Coere opens onboarding.", args: { min: 1, max: 1 }, mutates: true }],
  },
  {
    name: "emails",
    summary: "The email log: what was sent, to whom, and how it went.",
    defaultSub: "list",
    subs: [
      { name: "list", usage: "emails [list] [--days n]", summary: "The newest messages.", flags: [DAYS, ...LIST] },
      { name: "problems", usage: "emails problems [--days n]", summary: "Messages that bounced or failed.", flags: [DAYS, ...LIST] },
      { name: "setup", usage: "emails setup", summary: "How the site sends email.", flags: [JSON_FLAG] },
    ],
  },
  {
    name: "orgs",
    summary: "Organizations with their plan and totals.",
    defaultSub: "list",
    argSub: "show",
    subs: [
      { name: "list", usage: "orgs [list]", summary: "Every organization.", flags: LIST },
      { name: "show", usage: "orgs show <name|slug|id>", summary: "One organization and its members.", args: { min: 1, max: 1 }, flags: [JSON_FLAG] },
    ],
  },
  {
    name: "interested",
    summary: "The waitlist and interest lists.",
    usage: "interested [developers|connect|teams]",
    args: { min: 0, max: 1 },
    flags: LIST,
  },
  {
    name: "invites",
    summary: "Personal invite links from the Custom page.",
    defaultSub: "list",
    subs: [
      { name: "list", usage: "invites [list]", summary: "Every invite with its status, opens and uses.", flags: LIST },
      {
        name: "new",
        usage: "invites new <name> [--note text] [--company text] [--plan premium|ultra] [--months n | --until yyyy-mm-dd] [--ceiling dollars] [--link-days n] [--uses n] [--admin-note text] [--lang en|es|fr|nl|ja]",
        summary: "Make a personal invite link.",
        args: { min: 1, max: 6 },
        mutates: true,
        flags: [
          { name: "note", value: "text", help: "A personal note shown on their page." },
          { name: "company", value: "text", help: "A company or role line." },
          { name: "plan", value: "plan", choices: ["premium", "ultra"], help: "The free plan, premium unless set." },
          { name: "months", value: "n", int: { min: 1, max: 36 }, help: "Free for this many months. Free for good unless set." },
          { name: "until", value: "yyyy-mm-dd", help: "Free until this day." },
          { name: "ceiling", value: "dollars", help: "A higher monthly AI ceiling, 10.01 to 100." },
          { name: "link-days", value: "n", int: { min: 1, max: 365 }, help: "How long the link works, 30 days unless set." },
          { name: "uses", value: "n", int: { min: 1, max: 100 }, help: "How many accounts may use it, 1 unless set." },
          { name: "admin-note", value: "text", help: "A note for admins only." },
          { name: "lang", value: "lang", choices: locales, help: "The language of their page, en unless set." },
        ],
      },
      { name: "link", usage: "invites link <id>", summary: "Print an invite's link to copy.", args: { min: 1, max: 1 } },
      { name: "revoke", usage: "invites revoke <id>", summary: "End an invite link. A plan it gave stays.", args: { min: 1, max: 1 }, mutates: true },
    ],
  },
  {
    name: "inbox",
    summary: "Contact requests from the site's Contact form.",
    defaultSub: "list",
    subs: [
      { name: "list", usage: "inbox [list] [--status open|new|read|replied|archived|all]", summary: "Contact requests, newest first. Open hides the archived.", flags: [{ name: "status", value: "status", choices: ["open", "new", "read", "replied", "archived", "all"], help: "Only requests in this state, open unless set." }, ...LIST] },
      { name: "show", usage: "inbox show <id>", summary: "Print one contact request.", args: { min: 1, max: 1 } },
    ],
  },
  {
    name: "access",
    summary: "Access requests: list, approve and decline.",
    defaultSub: "list",
    subs: [
      { name: "list", usage: "access [list] [--status pending|approved|declined|all]", summary: "Access requests, newest first. Pending unless set.", flags: [{ name: "status", value: "status", choices: ["pending", "approved", "declined", "all"], help: "Only requests in this state, pending unless set." }, ...LIST] },
      {
        name: "approve",
        usage: "access approve <email|id> [--months n]",
        summary: "Approve: email a personal Coere Premium invite. Again resends a live one.",
        args: { min: 1, max: 1 },
        mutates: true,
        flags: [{ name: "months", value: "n", int: { min: 1, max: 36 }, help: "Free for this many months. Free for good unless set." }],
      },
      { name: "decline", usage: "access decline <email|id> [--email]", summary: "Decline. Sends nothing unless --email.", args: { min: 1, max: 1 }, mutates: true, flags: [{ name: "email", help: "Send a short email saying so." }] },
    ],
  },
  {
    name: "hiring",
    summary: "Job applications by role and status.",
    usage: "hiring [--role software-engineer-intern|marketing-officer|all] [--status new|reviewing|interview|offer|rejected|all]",
    flags: [
      { name: "role", value: "role", choices: ["software-engineer-intern", "marketing-officer", "all"], help: "Only one role, all unless set." },
      { name: "status", value: "status", choices: ["new", "reviewing", "interview", "offer", "rejected", "all"], help: "Only one status, all unless set." },
      ...LIST,
    ],
  },
  {
    name: "referrals",
    summary: "Referrals: list, void and restore.",
    defaultSub: "list",
    subs: [
      { name: "list", usage: "referrals [list] [--status pending|blocked|qualified|rewarded|expired|voided]", summary: "Referrals, newest first.", flags: [{ name: "status", value: "status", choices: REFERRAL_STATUSES, help: "Only referrals in this state." }, ...LIST] },
      { name: "void", usage: "referrals void <id> [--note text]", summary: "Void a referral. Credit it paid is taken back.", args: { min: 1, max: 1 }, mutates: true, flags: [{ name: "note", value: "text", help: "Why, for the review." }] },
      { name: "restore", usage: "referrals restore <id>", summary: "Restore a voided or blocked referral.", args: { min: 1, max: 1 }, mutates: true },
    ],
  },
  {
    name: "security",
    summary: "The security log: recent events, probes and addresses.",
    defaultSub: "events",
    subs: [
      { name: "events", usage: "security [events] [--kind kind]", summary: "The newest security events.", flags: [{ name: "kind", value: "kind", help: "Only events of this kind, such as sign_in_failed." }, ...LIST] },
      { name: "probes", usage: "security probes", summary: "Scanner probes and suspicious requests.", flags: LIST },
      { name: "ips", usage: "security ips", summary: "The last 30 days' addresses, most suspicious first.", flags: LIST },
      { name: "summary", usage: "security summary [--days n]", summary: "Counts by kind over the last days.", flags: [DAYS, JSON_FLAG] },
    ],
  },
  { name: "blocks", summary: "Address and network blocks.", usage: "blocks [--all]", flags: [{ name: "all", help: "Include blocks that ended in the last 30 days." }, ...LIST] },
  {
    name: "block",
    summary: "Block an address, a network, an email's account or an account.",
    mutates: true,
    subs: [
      { name: "ip", usage: "block ip <address> [--for 1h|1d|7d|30d|forever] [--reason text]", summary: "Block one IP address from the whole site.", args: { min: 1, max: 1 }, mutates: true, flags: blockFlags() },
      { name: "net", usage: "block net <address/bits> [--for ...] [--reason text]", summary: "Block a network, no wider than /8 or /32.", args: { min: 1, max: 1 }, mutates: true, flags: blockFlags() },
      { name: "email", usage: "block email <email>", summary: "Suspend the account that uses this email.", args: { min: 1, max: 1 }, mutates: true },
      { name: "user", usage: "block user <id|username|email>", summary: "Suspend an account. Its devices stop at their next request.", args: { min: 1, max: 1 }, mutates: true },
    ],
  },
  {
    name: "unblock",
    summary: "Lift a block on an address, a network, an email's account or an account, or lift a browser's accounts limit.",
    mutates: true,
    subs: [
      { name: "ip", usage: "unblock ip <address>", summary: "Lift the block on one address.", args: { min: 1, max: 1 }, mutates: true },
      { name: "net", usage: "unblock net <address/bits>", summary: "Lift the block on a network.", args: { min: 1, max: 1 }, mutates: true },
      { name: "email", usage: "unblock email <email>", summary: "Restore the account that uses this email.", args: { min: 1, max: 1 }, mutates: true },
      { name: "user", usage: "unblock user <id|username|email>", summary: "Restore a suspended account.", args: { min: 1, max: 1 }, mutates: true },
      { name: "device", usage: "unblock device <device id>", summary: "Let a browser make accounts again: clears its count, lifted for 7 days.", args: { min: 1, max: 1 }, mutates: true },
    ],
  },
  {
    name: "spend",
    summary: "AI spend today and this month, by model.",
    defaultSub: "all",
    subs: [
      { name: "all", usage: "spend", summary: "Today and this month.", flags: [JSON_FLAG] },
      { name: "today", usage: "spend today", summary: "Today (UTC) by model.", flags: [JSON_FLAG] },
      { name: "month", usage: "spend month", summary: "This month by model.", flags: [JSON_FLAG] },
    ],
  },
  {
    name: "limits",
    summary: "Plan limits and the monthly ceiling every account has.",
    defaultSub: "show",
    subs: [
      { name: "show", usage: "limits [show]", summary: "Each plan's limits and the ceiling.", flags: [JSON_FLAG] },
      { name: "set", usage: "limits set <dollars>", summary: "Set the monthly AI ceiling every account has.", args: { min: 1, max: 1 }, mutates: true },
    ],
  },
  {
    name: "dev",
    summary: "Developer accounts: API cost, speed and run details in the extension.",
    mutates: true,
    subs: [
      { name: "on", usage: "dev on <id|username|email>", summary: "Make an account a developer account.", args: { min: 1, max: 1 }, mutates: true },
      { name: "off", usage: "dev off <id|username|email>", summary: "Make a developer account an ordinary one again.", args: { min: 1, max: 1 }, mutates: true },
    ],
  },
  {
    name: "lock",
    summary: "Invite only: whether new accounts need a personal invite.",
    defaultSub: "show",
    subs: [
      { name: "show", usage: "lock", summary: "Whether invite only is on, and since when.", flags: [JSON_FLAG] },
      { name: "on", usage: "lock on", summary: "New accounts need a personal invite link. Existing accounts are not affected.", mutates: true },
      { name: "off", usage: "lock off", summary: "Anyone with Coere installed can make an account.", mutates: true },
    ],
  },
  { name: "stats", summary: "The product's running totals.", usage: "stats [--json]", flags: [JSON_FLAG] },
  { name: "growth", summary: "Growth headline figures.", usage: "growth [--range 7d|30d|90d|12m|all]", flags: [RANGE, JSON_FLAG] },
  { name: "retention", summary: "Retention headline figures.", usage: "retention [--range 7d|30d|90d|12m|all]", flags: [RANGE, JSON_FLAG] },
  {
    name: "export",
    summary: "Download every metric as a PDF or a spreadsheet.",
    subs: [
      { name: "all", usage: "export all pdf|xlsx [--range 7d|30d|90d|12m|all]", summary: "Everything every admin page shows, every table in full, with the definitions.", args: { min: 1, max: 1 }, flags: [RANGE] },
      { name: "pdf", usage: "export pdf [--range ...] [--page all|statistics|growth|retention|...]", summary: "A PDF of data: summary, every table in full, definitions.", flags: [RANGE, EXPORT_PAGE] },
      { name: "xlsx", usage: "export xlsx [--range ...] [--page all|statistics|growth|retention|...]", summary: "A spreadsheet with the same content, one sheet a table.", flags: [RANGE, EXPORT_PAGE] },
    ],
  },
  { name: "database", summary: "Table sizes and Row Level Security.", usage: "database", flags: LIST },
  { name: "launch", summary: "Each product's launch moment.", usage: "launch", flags: [JSON_FLAG] },
  { name: "whoami", summary: "Who this session is.", usage: "whoami" },
  { name: "clear", summary: "Clear the screen. Ctrl+L does too.", usage: "clear" },
  { name: "exit", summary: "Close the terminal. Esc does too.", usage: "exit" },
];

function blockFlags(): FlagSpec[] {
  return [
    { name: "for", value: "length", choices: BLOCK_FOR, help: "How long the block lasts, 1d unless set." },
    { name: "reason", value: "text", help: "Why, shown on the Security console." },
  ];
}

export const COMMAND_NAMES: readonly string[] = COMMANDS.map((c) => c.name);

export function findCommand(name: string): CommandSpec | undefined {
  return COMMANDS.find((c) => c.name === name);
}

export function findSub(cmd: CommandSpec, name: string | null | undefined): SubSpec | undefined {
  return name ? cmd.subs?.find((s) => s.name === name) : undefined;
}

/** The flags a command takes where it stands: its subcommand's, else its own. */
export function flagsFor(cmd: CommandSpec, sub: SubSpec | undefined): readonly FlagSpec[] {
  if (sub) return sub.flags ?? [];
  return cmd.subs ? allFlags(cmd) : (cmd.flags ?? []);
}

/** Every flag a command or any of its subcommands takes, each name once. */
export function allFlags(cmd: CommandSpec): FlagSpec[] {
  const out = new Map<string, FlagSpec>();
  for (const f of cmd.flags ?? []) out.set(f.name, f);
  for (const s of cmd.subs ?? []) for (const f of s.flags ?? []) if (!out.has(f.name)) out.set(f.name, f);
  return [...out.values()];
}

/**
 * `ls` and bare `help`: every command with one line each, the names lined
 * up. On a screen narrower than a line, a summary wraps under itself.
 */
export function listing(columns = Infinity): string {
  const width = Math.max(...COMMANDS.map((c) => c.name.length)) + 2;
  const room = Math.max(16, columns - width);
  return COMMANDS.map((c) =>
    wrapWords(c.summary, room)
      .map((line, i) => `${(i === 0 ? c.name : "").padEnd(width)}${line}`)
      .join("\n"),
  ).join("\n");
}

/** `help <command>`: its summary, usage and flags. */
export function helpFor(name: string): string | null {
  const cmd = findCommand(name);
  if (!cmd) return null;
  const lines = [`${cmd.name}: ${cmd.summary}`, ""];
  if (cmd.subs) {
    lines.push("Usage:");
    for (const s of cmd.subs) lines.push(`  ${s.usage}`, `      ${s.summary}${s.mutates ? " Asks first." : ""}`);
  } else if (cmd.usage) {
    lines.push("Usage:", `  ${cmd.usage}`);
  }
  const flags = allFlags(cmd);
  if (flags.length) {
    lines.push("", "Flags:");
    const shown = flags.map((f) => [`--${f.name}${f.value ? ` <${f.value}>` : ""}`, f.help] as const);
    const w = Math.max(...shown.map(([a]) => a.length)) + 2;
    for (const [a, b] of shown) lines.push(`  ${a.padEnd(w)}${b}`);
  }
  return lines.join("\n");
}
