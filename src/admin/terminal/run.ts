/**
 * What each terminal command does. Reads go to the admin data routes the
 * panel's own pages read (each checks the admin session); changes go
 * through the panel's own server actions (each checks the session again,
 * counts against the admin write limits and logs as it does on its page).
 * Nothing here reaches the database itself. Everything that changes state
 * prints exactly what will change and runs only after `y`.
 *
 * The routes, the actions and the screen are handed in (`Io`), so the tests
 * drive every command, and the confirmation step, with stand ins.
 */

import type { AdminResult } from "@/lib/admin/action";
import { deleteQuestion, type DeletionPreview } from "@/lib/admin/account-deletion";
import type { EmailPayload, EmailMessageRow } from "@/lib/admin/email";
import type { GrowthPayload, ReferralsPage } from "@/lib/admin/growth";
import { claimedCell, type InviteRow } from "@/lib/admin/invite-rows";
import type { InvitesPayload } from "@/lib/admin/invites";
import type { LookupAccount, LookupPayload } from "@/lib/admin/lookup";
import { FULL_RESET_LINES } from "@/lib/admin/full-reset";
import { RESET_LINES } from "@/lib/admin/memory-reset";
import type { RetentionPayload } from "@/lib/admin/retention";
import { cleanDeviceId, type SecurityEventView } from "@/lib/admin/security-view";
import type { CostPayload, DatabasePayload, InterestedPayload, LimitsPayload, OrgDetailPayload, OrgsPayload, SecurityPayload, StatisticsPayload, UserDetailPayload, UsersPayload } from "@/lib/admin/types";
import type { ReferralRow } from "@/lib/admin/growth-rows";
import { bytes, compact, dollars, whole } from "@/lib/dashboard/format";
import { parseIp, parseRange } from "@/lib/security/ip";

import { CANCELLED, isYes } from "./confirm";
import { BLOCK_FOR_FORM, helpFor, listing, type BLOCK_FOR } from "./commands";
import { intFlag, parse, textFlag, type Parsed } from "./parse";
import { access, hiring, inbox } from "./requests";
import { columns, dayOf, paginate, pairs, pct, table, when, type Column } from "./table";

/** How a line is drawn. "table" keeps its lines and scrolls sideways; the rest wrap at the edge. */
export type Tone = "out" | "table" | "error" | "muted" | "ok";

export type InviteMade = AdminResult & { link?: string };

/** The panel's own server actions, as their pages call them. */
export interface Actions {
  blockAddress(form: FormData): Promise<AdminResult>;
  unblockAddress(id: number): Promise<AdminResult>;
  liftDevice(id: string): Promise<AdminResult>;
  setStatus(userId: string, status: string): Promise<AdminResult>;
  setPlan(userId: string, form: FormData): Promise<AdminResult>;
  revokeAllDevices(userId: string): Promise<AdminResult>;
  deleteAccount(input: { userId: string; confirm: true }): Promise<AdminResult>;
  resetMemory(input: { userId: string; confirm: true }): Promise<AdminResult>;
  resetEverything(input: { userId: string; confirm: true }): Promise<AdminResult>;
  createInvite(form: FormData): Promise<InviteMade>;
  revokeInvite(id: number): Promise<AdminResult>;
  voidReferral(id: number, form: FormData): Promise<AdminResult>;
  restoreReferral(id: number): Promise<AdminResult>;
  setSpendCeiling(form: FormData): Promise<AdminResult>;
  setInviteLock(on: boolean, confirmed: boolean): Promise<AdminResult>;
  setDeveloper(userId: string, on: boolean): Promise<AdminResult>;
  approveAccess(ids: number[], o: { months?: number | null; via?: string }): Promise<AdminResult>;
  declineAccess(ids: number[], o: { email?: boolean; via?: string }): Promise<AdminResult>;
}

export interface Io {
  /** GET an admin data route; throws an Error whose message reads plainly. */
  get<T>(path: string): Promise<T>;
  actions: Actions;
  /** Prints what will change and asks; true only on y. */
  confirm(lines: string[]): Promise<boolean>;
  /** Prints what will change and asks `question`; the line typed, or null when cancelled. */
  ask(lines: string[], question: string): Promise<string | null>;
  print(text: string, tone?: Tone): void;
  clear(): void;
  close(): void;
  /** Opens a panel page, closing the terminal. */
  open(href: string): void;
  /** How many characters fit on a line. */
  width: number;
  /** Fetches an admin file and hands it to the browser to save; throws an Error that reads plainly. */
  download(path: string): Promise<{ name: string; bytes: number }>;
}

const SOON = "It reaches every server within about 30 seconds.";

class Plain extends Error {}
const fail = (msg: string): never => {
  throw new Plain(msg);
};

const enc = encodeURIComponent;
const listOpts = (p: Parsed) => ({ limit: intFlag(p.flags, "limit", 20), page: intFlag(p.flags, "page", 1), json: p.flags.json === true });

function printJson(io: Io, value: unknown): void {
  io.print(JSON.stringify(value, null, 2));
}

/** A page of rows as a table with its footer, or the page as JSON. */
function printRows<T>(io: Io, p: Parsed, all: readonly T[], cols: readonly Column<T>[], o: { more?: boolean; empty?: string } = {}): void {
  const { limit, page, json } = listOpts(p);
  const paged = paginate(all, limit, page, o.more);
  if (json) return printJson(io, paged.rows);
  if (!paged.total) return io.print(o.empty ?? "Nothing to show.", "muted");
  io.print(table(cols, paged.rows), "table");
  io.print(paged.footer, "muted");
}

function report(io: Io, r: AdminResult): void {
  if (r.ok) io.print(r.notice, "ok");
  else io.print(r.error, "error");
}

const form = (fields: Record<string, string | undefined>): FormData => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) f.set(k, v);
  return f;
};

// Accounts ------------------------------------------------------------------------------------

const who = (a: Pick<LookupAccount, "username" | "displayName" | "id">) => a.username ?? a.displayName ?? a.id;
const blockedLine = (a: LookupAccount) => (a.lastIp ? (a.ipBlocks.length ? `${a.lastIp} (blocked)` : a.lastIp) : "-");

/** One account named by id, email or username, or a plain error saying why not. */
export async function resolveAccount(io: Io, raw: string): Promise<LookupAccount> {
  const q = raw.trim();
  if (!q) fail("Name the account: an id, an email or a username.");
  if (parseIp(q)) fail(`${q} is an address. Use users search ${q} to see who used it.`);
  const found = await io.get<LookupPayload>(`/api/admin/lookup?q=${enc(q)}`);
  const low = q.toLowerCase();
  const exact = found.accounts.filter((a) => a.id === q || a.email?.toLowerCase() === low || a.username?.toLowerCase() === low);
  if (exact.length === 1) return exact[0];
  if (found.accounts.length === 1 && found.kind !== "name") return found.accounts[0];
  if (!found.accounts.length) fail(`No account matches ${q}.`);
  const names = found.accounts.slice(0, 5).map((a) => a.username ?? a.email ?? a.id);
  return fail(`Several accounts match ${q}: ${names.join(", ")}${found.accounts.length > 5 ? " and more" : ""}. Use the id, the full email or the exact username.`);
}

const ACCOUNT_COLUMNS: Column<LookupAccount>[] = [
  { label: "USERNAME", cell: (a) => a.username ?? "-", max: 24 },
  { label: "EMAIL", cell: (a) => a.email ?? "-", max: 30 },
  { label: "PLAN", cell: (a) => a.plan },
  { label: "STATUS", cell: (a) => a.status },
  { label: "JOINED", cell: (a) => dayOf(a.createdAt) },
  { label: "LAST SEEN", cell: (a) => when(a.lastSeenAt) },
  { label: "DEVICES", cell: (a) => whole(a.devices), right: true },
  { label: "LAST IP", cell: blockedLine },
];

async function usersList(io: Io, p: Parsed): Promise<void> {
  const { limit, page } = listOpts(p);
  const sort = textFlag(p.flags, "sort") ?? "joined";
  const win = textFlag(p.flags, "window") ?? "all";
  const want = limit * page;
  const rows: UsersPayload["rows"] = [];
  let after: string | null = null;
  let more = false;
  // The route pages 50 at a time; read as many pages as the page asked for needs, at most 10.
  for (let i = 0; i < 10; i++) {
    const q: string = `/api/admin/users?sort=${enc(sort)}&window=${enc(win)}${after ? `&after=${enc(after)}` : ""}`;
    const got: UsersPayload = await io.get<UsersPayload>(q);
    if (i === 0 && !p.flags.json) io.print(`${whole(got.counts.accounts)} accounts, ${whole(got.counts.suspended)} suspended, ${whole(got.counts.liveDevices)} live devices. AI spend this month ${dollars(got.counts.monthCostMicros)}.`, "muted");
    rows.push(...got.rows);
    after = got.next;
    more = after !== null;
    if (!after || rows.length >= want) break;
  }
  printRows(io, p, rows, [
    { label: "USERNAME", cell: (r) => r.username ?? "-", max: 24 },
    { label: "NAME", cell: (r) => r.displayName ?? "-", max: 24 },
    { label: "PLAN", cell: (r) => r.plan },
    { label: "STATUS", cell: (r) => r.status },
    { label: "JOINED", cell: (r) => dayOf(r.createdAt) },
    { label: "LAST SEEN", cell: (r) => when(r.lastSeenAt) },
    { label: "DEVICES", cell: (r) => whole(r.devices), right: true },
    { label: "MONTH", cell: (r) => dollars(r.monthCostMicros), right: true },
  ], { more });
}

async function usersSearch(io: Io, p: Parsed): Promise<void> {
  const q = p.args.join(" ");
  const found = await io.get<LookupPayload>(`/api/admin/lookup?q=${enc(q)}`);
  if (p.flags.json) return printJson(io, found);
  if (found.address) {
    const a = found.address;
    const state = a.blocks.length ? `blocked by ${a.blocks.map((b) => `${b.target} (${b.source})`).join(", ")}` : "not blocked";
    io.print(`${a.ip}: ${state}. ${whole(a.events)} security events in the last 30 days. Network ${a.network}.`, a.blocks.length ? "error" : "muted");
  }
  printRows(io, p, found.accounts, ACCOUNT_COLUMNS, { empty: found.address ? "No account was seen at this address in the last 30 days." : `No account matches ${q}.` });
}

async function usersShow(io: Io, p: Parsed): Promise<void> {
  const a = await resolveAccount(io, p.args[0]);
  const d = await io.get<UserDetailPayload>(`/api/admin/users/${enc(a.id)}?range=30d`);
  if (p.flags.json) {
    // The year of days and the peak grid are the panel's charts; the JSON keeps to the account.
    return printJson(io, { account: a, ...d, activity: undefined });
  }
  const u = d.user;
  io.print(
    pairs([
      ["Username", u.username ?? "-"],
      ["Name", u.displayName ?? "-"],
      ["Email", a.email ?? "-"],
      ["Id", u.id],
      ["Plan", d.growth?.grant ? `${u.plan} (free from ${d.growth.grant.source}${d.growth.grant.endsAt ? ` until ${dayOf(d.growth.grant.endsAt)}` : ""})` : u.plan],
      ["Status", u.status],
      ["Organization", u.org ? `${u.org.name} (${u.org.role})` : "-"],
      ["Joined", when(u.createdAt)],
      ["Last seen", when(u.lastSeenAt)],
      ["Devices", `${whole(u.devices)} live`],
      ["Last address", a.lastIp ? `${a.lastIp} at ${when(a.lastIpAt)}${a.ipBlocks.length ? `, blocked by ${a.ipBlocks.map((b) => b.target).join(", ")}` : ""}` : "None in the last 30 days"],
      ["Spend this month", `${dollars(d.month.costMicros)} over ${whole(d.month.requests)} requests`],
      ["Spend, lifetime", dollars(u.lifetimeCostMicros)],
      ["Tokens saved", compact(u.tokensSaved)],
      ["Memory", d.memory ? `${whole(d.memory.memories)} memories, ${bytes(d.memory.bytes)}` : "No backup"],
      ["Credit", d.growth ? dollars(d.growth.creditMicros) : "-"],
    ]),
  );
  if (d.devices.length) {
    io.print("");
    io.print(
      table(
          [
            { label: "DEVICE", cell: (x) => x.name, max: 28 },
            { label: "VERSION", cell: (x) => x.version ?? "-" },
            { label: "CONNECTED", cell: (x) => when(x.createdAt) },
            { label: "LAST USED", cell: (x) => when(x.lastUsedAt) },
            { label: "STATE", cell: (x) => (x.revokedAt ? `revoked ${dayOf(x.revokedAt)}` : "live") },
          ],
          d.devices.slice(0, 20),
        ),
      "table",
    );
  }
  io.print(`Open the panel: /admin/users/${u.id}`, "muted");
}

async function usersPlan(io: Io, p: Parsed): Promise<void> {
  const a = await resolveAccount(io, p.args[0]);
  const plan = p.args[1].toLowerCase();
  if (plan === a.plan) return io.print(`${who(a)} is already on ${plan}.`, "muted");
  if (!(await io.confirm([`Move ${who(a)} (${a.id}) from plan ${a.plan} to ${plan}.`, "A free plan an invite gave ends here."]))) return;
  report(io, await io.actions.setPlan(a.id, form({ plan })));
}

async function usersRevoke(io: Io, p: Parsed): Promise<void> {
  const a = await resolveAccount(io, p.args[0]);
  if (!a.devices) return io.print(`${who(a)} has no connected device.`, "muted");
  if (!(await io.confirm([`Disconnect every Coere browser of ${who(a)}: ${a.devices} live ${a.devices === 1 ? "device" : "devices"}.`, "Each must sign in and connect again."]))) return;
  report(io, await io.actions.revokeAllDevices(a.id));
}

/**
 * users delete: prints what goes, then asks `Delete <username>? [y/N]` as
 * every other change asks. Only y or yes runs it; the action is sent an
 * explicit confirm.
 */
async function usersDelete(io: Io, p: Parsed): Promise<void> {
  const a = await resolveAccount(io, p.args[0]);
  const d = await io.get<DeletionPreview>(`/api/admin/users/${enc(a.id)}/deletion`);
  if (d.refusal) return io.print(d.refusal, "error");
  const answer = await io.ask(d.lines, deleteQuestion(d));
  if (answer === null) return;
  if (!isYes(answer)) return io.print(CANCELLED, "muted");
  report(io, await io.actions.deleteAccount({ userId: d.id, confirm: true }));
}

/**
 * memory reset: prints which account and what goes and stays, then asks
 * "Are you sure? [y/N]" as every other change asks. Only y or yes runs it;
 * the action is sent an explicit confirm.
 */
async function memoryReset(io: Io, p: Parsed): Promise<void> {
  const a = await resolveAccount(io, p.args[0]);
  if (!(await io.confirm([`Reset the memory of ${who(a)} (${a.id}).`, ...RESET_LINES]))) return;
  report(io, await io.actions.resetMemory({ userId: a.id, confirm: true }));
}

/**
 * reset all: prints which account and what goes and stays, then asks
 * "Are you sure? [y/N]" as every other change asks. Only y or yes runs it;
 * the action is sent an explicit confirm.
 */
async function resetAll(io: Io, p: Parsed): Promise<void> {
  const a = await resolveAccount(io, p.args[0]);
  if (!(await io.confirm([`Reset everything of ${who(a)} (${a.id}).`, ...FULL_RESET_LINES]))) return;
  report(io, await io.actions.resetEverything({ userId: a.id, confirm: true }));
}

// Blocks ---------------------------------------------------------------------------------------

type Target = { kind: "ip" | "net"; text: string; range: NonNullable<ReturnType<typeof parseRange>> } | { kind: "email" | "user"; text: string };

/** What a block or unblock names: an address, a network, an email or an account. */
export function readTarget(kind: string | null, raw: string): Target {
  const s = raw.trim();
  const k = kind ?? (s.includes("/") && parseRange(s) ? "net" : parseIp(s) ? "ip" : s.includes("@") ? "email" : "user");
  if (k === "ip") {
    const ip = parseIp(s);
    if (!ip) fail(`${s} is not one IP address. For a network, use net with address/bits.`);
    return { kind: "ip", text: ip!.text, range: parseRange(ip!.text)! };
  }
  if (k === "net") {
    const range = parseRange(s);
    if (!range || !s.includes("/")) fail(`${s} is not a network. Write it as address/bits, such as 203.0.113.0/24, no wider than /8 (IPv4) or /32 (IPv6).`);
    return { kind: "net", text: range!.text, range: range! };
  }
  if (k === "email" && !s.includes("@")) fail(`${s} is not an email.`);
  return { kind: k as "email" | "user", text: s };
}

const LENGTH_WORDS: Record<(typeof BLOCK_FOR)[number], string> = { "1h": "for 1 hour", "1d": "for 1 day", "7d": "for 7 days", "30d": "for 30 days", forever: "until lifted" };
const LENGTH_MS: Record<(typeof BLOCK_FOR)[number], number | null> = { "1h": 3_600_000, "1d": 86_400_000, "7d": 604_800_000, "30d": 2_592_000_000, forever: null };
export const DEFAULT_REASON = "Blocked from the admin terminal";

export async function blockAddressFlow(io: Io, target: { kind: "ip" | "net"; text: string }, length: (typeof BLOCK_FOR)[number], reason: string, now = Date.now()): Promise<void> {
  const shown = target.text.replace(/\/(32|128)$/, "");
  const ms = LENGTH_MS[length];
  const lines = [
    `Block ${target.kind === "net" ? "the network" : "the address"} ${shown} from the whole site ${LENGTH_WORDS[length]}${ms ? ` (until ${when(new Date(now + ms).toISOString())})` : ""}.`,
    `Reason: ${reason}`,
    `Every request from it gets a 403. ${SOON}`,
  ];
  if (!(await io.confirm(lines))) return;
  report(io, await io.actions.blockAddress(form({ target: target.text, for: BLOCK_FOR_FORM[length], reason })));
}

/** What suspending does to an account's devices, in words that fit any count. */
export function devicesStop(n: number): string {
  if (n === 0) return "It has no connected device, and none can connect while it is suspended.";
  return `Its ${n} live ${n === 1 ? "device stops" : "devices stop"} working at the next request.`;
}

async function setAccountStatus(io: Io, a: LookupAccount, status: "active" | "suspended"): Promise<void> {
  if (a.status === status) return io.print(`${who(a)} is already ${status}.`, "muted");
  const label = `${who(a)}${a.email ? ` (${a.email})` : ""}`;
  const lines =
    status === "suspended"
      ? [`Suspend the account ${label}.`, `${devicesStop(a.devices)} unblock user restores it.`]
      : [`Restore the account ${label}.`, "Its devices work again from their next request."];
  if (!(await io.confirm(lines))) return;
  report(io, await io.actions.setStatus(a.id, status));
}

async function block(io: Io, p: Parsed): Promise<void> {
  const t = readTarget(p.sub, p.args[0]);
  if ("range" in t) {
    const length = (textFlag(p.flags, "for") ?? "1d") as (typeof BLOCK_FOR)[number];
    return blockAddressFlow(io, t, length, textFlag(p.flags, "reason") ?? DEFAULT_REASON);
  }
  return setAccountStatus(io, await resolveAccount(io, t.text), "suspended");
}

async function unblock(io: Io, p: Parsed): Promise<void> {
  if (p.sub === "device") {
    const id = cleanDeviceId(p.args[0]);
    if (!id) return io.print("Paste the device id from the refused sign up: 8 to 128 letters, digits, dashes or underscores.", "error");
    if (!(await io.confirm([`Lift the browser ${id.slice(0, 8)}… for 7 days.`, "Its count of accounts starts again from zero, so it may sign up again."]))) return;
    return report(io, await io.actions.liftDevice(id));
  }
  const t = readTarget(p.sub, p.args[0]);
  if (!("range" in t)) return setAccountStatus(io, await resolveAccount(io, t.text), "active");
  const want = t.range.text;
  const base = t.text.replace(/\/\d+$/, "");
  const found = await io.get<LookupPayload>(`/api/admin/lookup?q=${enc(base)}`);
  const blocks = found.address?.blocks ?? [];
  const exact = blocks.filter((b) => parseRange(b.target)?.text === want);
  if (!exact.length) {
    if (blocks.length) return io.print(`${base} has no block of its own. It is covered by ${blocks.map((b) => b.target).join(", ")}. Unblock that with unblock net ${blocks[0].target}.`, "error");
    return io.print(`No live block on ${t.text.replace(/\/(32|128)$/, "")}.`, "muted");
  }
  const b = exact[0];
  if (!(await io.confirm([`Lift the ${b.source === "auto" ? "automatic" : "manual"} block on ${b.target}${b.expiresAt ? `, set to end ${when(b.expiresAt)}` : ", set until lifted"}.`, `Requests from it are let through again. ${SOON}`]))) return;
  report(io, await io.actions.unblockAddress(b.id));
}

// Lists ----------------------------------------------------------------------------------------

const EMAIL_COLUMNS: Column<EmailMessageRow>[] = [
  { label: "WHEN", cell: (m) => when(m.at) },
  { label: "KIND", cell: (m) => m.kind },
  { label: "TO", cell: (m) => m.to, max: 32 },
  { label: "STATUS", cell: (m) => m.status },
  { label: "ERROR", cell: (m) => m.error ?? "", max: 40 },
];

async function emails(io: Io, p: Parsed): Promise<void> {
  const days = intFlag(p.flags, "days", 30);
  const e = await io.get<EmailPayload>(`/api/admin/email?days=${days}`);
  if (p.sub === "setup") {
    if (p.flags.json) return printJson(io, e.setup);
    const mode = { resend: "Resend", sink: "A local folder (no email leaves this computer)", off: "Off" }[e.setup.mode];
    return io.print(pairs([["Sends with", mode], ["From", e.setup.from ?? "-"], ["Missing", e.setup.missing.join(", ") || "Nothing"], ["Bounce webhook", e.setup.webhook ? "Set" : "Not set"]]));
  }
  if (!e.migrated) return io.print("The email log needs migration 20261203100000_email_auth.", "error");
  const rows = p.sub === "problems" ? e.problems : e.recent;
  if (!p.flags.json) io.print(`Last ${days} days: ${whole(e.totals.all)} messages, ${whole(e.totals.delivered)} delivered, ${whole(e.totals.bounced)} bounced, ${whole(e.totals.failed)} failed.`, "muted");
  printRows(io, p, rows, EMAIL_COLUMNS, { empty: p.sub === "problems" ? "No message bounced or failed." : "No email in this window." });
}

async function orgs(io: Io, p: Parsed): Promise<void> {
  const list = await io.get<OrgsPayload>("/api/admin/organizations");
  if (p.sub !== "show") {
    return printRows(io, p, list.rows, [
      { label: "NAME", cell: (o) => o.name, max: 28 },
      { label: "SLUG", cell: (o) => o.slug, max: 24 },
      { label: "PLAN", cell: (o) => o.plan },
      { label: "MEMBERS", cell: (o) => whole(o.members), right: true },
      { label: "MEMORIES", cell: (o) => whole(o.memories), right: true },
      { label: "SAVED", cell: (o) => compact(o.tokensSaved), right: true },
      { label: "COST", cell: (o) => dollars(o.costMicros), right: true },
      { label: "CREATED", cell: (o) => dayOf(o.createdAt) },
    ], { empty: "No organization yet." });
  }
  const q = p.args[0].toLowerCase();
  const exact = list.rows.filter((o) => o.id === p.args[0] || o.slug.toLowerCase() === q || o.name.toLowerCase() === q);
  const loose = exact.length ? exact : list.rows.filter((o) => o.name.toLowerCase().startsWith(q) || o.slug.toLowerCase().startsWith(q));
  if (!loose.length) fail(`No organization matches ${p.args[0]}.`);
  if (loose.length > 1) fail(`Several organizations match: ${loose.slice(0, 5).map((o) => o.slug).join(", ")}. Use the slug.`);
  const d = await io.get<OrgDetailPayload>(`/api/admin/organizations/${enc(loose[0].id)}`);
  if (p.flags.json) return printJson(io, d);
  io.print(pairs([["Name", d.org.name], ["Slug", d.org.slug], ["Id", d.org.id], ["Plan", d.org.plan], ["Members", whole(d.totals.members)], ["Memories", whole(d.totals.memories)], ["Tokens saved", compact(d.totals.tokensSaved)], ["AI spend", dollars(d.totals.costMicros)], ["Open invites", whole(d.invites.length)], ["Created", when(d.org.createdAt)]]));
  io.print("");
  io.print(table([
    { label: "MEMBER", cell: (m: OrgDetailPayload["members"][number]) => m.name, max: 24 },
    { label: "USERNAME", cell: (m) => m.username ?? "-" },
    { label: "ROLE", cell: (m) => m.role },
    { label: "JOINED", cell: (m) => dayOf(m.joinedAt) },
    { label: "MEMORIES", cell: (m) => whole(m.memories), right: true },
  ], d.members), "table");
  io.print(`Open the panel: /admin/organizations/${d.org.id}`, "muted");
}

async function interested(io: Io, p: Parsed): Promise<void> {
  const list = (p.args[0] ?? "developers").toLowerCase();
  if (!["developers", "connect", "teams"].includes(list)) fail("Pick a list: developers, connect or teams.");
  const d = await io.get<InterestedPayload>(`/api/admin/interested?list=${list}`);
  if (!p.flags.json) io.print(`Developers ${whole(d.counts.developers)}, Connect ${whole(d.counts.connect)}, Teams ${whole(d.counts.teams)}. Showing ${list}.`, "muted");
  printRows(io, p, d.rows, [
    { label: "EMAIL", cell: (r) => r.email, max: 36 },
    { label: "SOURCE", cell: (r) => r.source ?? "-" },
    { label: "JOINED", cell: (r) => when(r.createdAt) },
  ], { empty: "Nobody on this list yet." });
}

const planWords = (r: Pick<InviteRow, "planId" | "grantMonths" | "grantUntil">) => {
  const plan = r.planId === "premium" ? "Coere Premium" : r.planId === "ultra" ? "Coere Ultra" : r.planId;
  if (r.grantMonths) return `${plan}, free ${r.grantMonths} ${r.grantMonths === 1 ? "month" : "months"}`;
  if (r.grantUntil) return `${plan}, free until ${r.grantUntil}`;
  return `${plan}, free for good`;
};

async function readInvites(io: Io): Promise<InviteRow[]> {
  const d = await io.get<InvitesPayload>("/api/admin/custom");
  if (d.needsMigration) fail("Invites need migration 20261210000000_growth.");
  return d.invites;
}

async function findInvite(io: Io, raw: string): Promise<InviteRow> {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id < 1) fail("Give the invite's number from invites list.");
  const hit = (await readInvites(io)).find((i) => i.id === id);
  return hit ?? fail(`No invite ${id}.`);
}

async function invites(io: Io, p: Parsed): Promise<void> {
  if (p.sub === "new") return newInvite(io, p);
  if (p.sub === "link") {
    const i = await findInvite(io, p.args[0]);
    io.print(`Invite ${i.id} for ${i.name}. Send it to them only:`, "muted");
    return io.print(i.link);
  }
  if (p.sub === "revoke") {
    const i = await findInvite(io, p.args[0]);
    if (i.revokedAt) return io.print(`Invite ${i.id} is already revoked.`, "muted");
    if (!(await io.confirm([`Revoke invite ${i.id} for ${i.name} (${i.status}, ${i.uses} of ${i.maxUses} ${i.maxUses === 1 ? "use" : "uses"}).`, "The link stops working. A plan it already gave stays."]))) return;
    return report(io, await io.actions.revokeInvite(i.id));
  }
  // The list never prints a link or a code; invites link <id> does, on purpose.
  printRows(io, p, await readInvites(io), [
    { label: "ID", cell: (i) => String(i.id), right: true },
    { label: "NAME", cell: (i) => i.name, max: 24 },
    { label: "STATUS", cell: (i) => i.status },
    { label: "CLAIMED", cell: (i) => claimedCell(i, dayOf), max: 34 },
    { label: "PLAN", cell: (i) => planWords(i), max: 34 },
    { label: "USES", cell: (i) => `${i.uses}/${i.maxUses}`, right: true },
    { label: "OPENS", cell: (i) => whole(i.opens), right: true },
    { label: "EXPIRES", cell: (i) => dayOf(i.expiresAt) },
    { label: "CREATED", cell: (i) => dayOf(i.createdAt) },
  ], { empty: "No invite yet. Make one with invites new <name>." });
}

const LANG_NAME: Record<string, string> = { en: "English", es: "Spanish", fr: "French", nl: "Dutch", ja: "Japanese" };

async function newInvite(io: Io, p: Parsed): Promise<void> {
  const name = p.args.join(" ").trim();
  const months = textFlag(p.flags, "months");
  const until = textFlag(p.flags, "until");
  if (months && until) fail("Give --months or --until, not both.");
  const plan = textFlag(p.flags, "plan") ?? "premium";
  const lang = textFlag(p.flags, "lang") ?? "en";
  const linkDays = textFlag(p.flags, "link-days") ?? "30";
  const uses = textFlag(p.flags, "uses") ?? "1";
  const ceiling = textFlag(p.flags, "ceiling");
  const note = textFlag(p.flags, "note");
  const company = textFlag(p.flags, "company");
  const adminNote = textFlag(p.flags, "admin-note");
  const lines = [
    `Make a personal invite link for ${name}.`,
    `Plan: ${planWords({ planId: plan, grantMonths: months ? Number(months) : null, grantUntil: until ?? null })}.`,
    `The link works ${linkDays} ${linkDays === "1" ? "day" : "days"} for ${uses} ${uses === "1" ? "account" : "accounts"}. Their page is in ${LANG_NAME[lang] ?? lang}.`,
  ];
  if (ceiling) lines.push(`Monthly AI ceiling: $${ceiling.replace(/^\$/, "")}.`);
  if (company) lines.push(`Company or role: ${company}`);
  if (note) lines.push(`Personal note: ${note}`);
  if (adminNote) lines.push(`Admin note: ${adminNote}`);
  if (!(await io.confirm(lines))) return;
  const r = await io.actions.createInvite(
    form({ name, note, company, plan, lang, duration: months ? "months" : until ? "until" : "forever", months, until, ceiling, linkDays, maxUses: uses, adminNote }),
  );
  report(io, r);
  if (r.ok && r.link) io.print(r.link);
}

async function readReferrals(io: Io, status: string | undefined, want: number): Promise<{ rows: ReferralRow[]; more: boolean }> {
  const rows: ReferralRow[] = [];
  let before: number | null = null;
  for (let i = 0; i < 10; i++) {
    const page: ReferralsPage = await io.get<ReferralsPage>(`/api/admin/growth/referrals?${status ? `status=${enc(status)}&` : ""}${before ? `before=${before}` : ""}`);
    if (page.needsMigration) fail("Referrals need migration 20261210000000_growth.");
    rows.push(...page.rows);
    before = page.next;
    if (!before || rows.length >= want) break;
  }
  return { rows, more: before !== null };
}

const STATUS_WORD: Record<string, string> = { pending: "Waiting", blocked: "Blocked", qualified: "Qualified, no credit", rewarded: "Rewarded", expired: "Expired", voided: "Voided" };
const refLine = (r: ReferralRow) => `referral ${r.id} (${r.referrerUsername ?? "a deleted account"} referred ${r.referredUsername ?? "a deleted account"}, ${STATUS_WORD[r.status] ?? r.status})`;

async function referrals(io: Io, p: Parsed): Promise<void> {
  if (p.sub === "void" || p.sub === "restore") {
    const id = Number(p.args[0]);
    if (!Number.isSafeInteger(id) || id < 1) fail("Give the referral's number from referrals list.");
    const { rows } = await readReferrals(io, undefined, 500);
    const r = rows.find((x) => x.id === id);
    const what = r ? refLine(r) : `referral ${id}`;
    if (p.sub === "void") {
      if (r?.status === "voided") return io.print(`Referral ${id} is already voided.`, "muted");
      const note = textFlag(p.flags, "note");
      if (!(await io.confirm([`Void ${what}.`, r?.status === "rewarded" ? "The $5 credit it paid is taken back from the ledger." : "No credit is paid for it.", ...(note ? [`Note: ${note}`] : [])]))) return;
      return report(io, await io.actions.voidReferral(id, form({ note })));
    }
    if (r && r.status !== "voided" && r.status !== "blocked") return io.print("Only a voided or blocked referral can be restored.", "error");
    if (!(await io.confirm([`Restore ${what}.`, r?.status === "blocked" ? "It is let through and paid when the friend qualifies." : "It goes back to where it stood, and is paid again if it was."]))) return;
    return report(io, await io.actions.restoreReferral(id));
  }
  const { limit, page } = listOpts(p);
  const { rows, more } = await readReferrals(io, textFlag(p.flags, "status"), limit * page);
  printRows(io, p, rows, [
    { label: "ID", cell: (r) => String(r.id), right: true },
    { label: "CREATED", cell: (r) => dayOf(r.createdAt) },
    { label: "STATUS", cell: (r) => STATUS_WORD[r.status] ?? r.status },
    { label: "REFERRER", cell: (r) => r.referrerUsername ?? "-", max: 22 },
    { label: "FRIEND", cell: (r) => r.referredUsername ?? "-", max: 22 },
    { label: "QUALIFIED", cell: (r) => dayOf(r.qualifiedAt) },
    { label: "NOTE", cell: (r) => r.voidNote ?? r.blockReason ?? "", max: 30 },
  ], { more, empty: "No referral yet." });
}

const PROBES = new Set(["scanner_probe", "suspicious_request", "blocked_request"]);

const EVENT_COLUMNS: Column<SecurityEventView>[] = [
  { label: "WHEN", cell: (e) => when(e.at) },
  { label: "KIND", cell: (e) => e.kind },
  { label: "ADDRESS", cell: (e) => e.ip ?? "-" },
  { label: "ACCOUNT", cell: (e) => e.account ?? "-", max: 20 },
  { label: "ROUTE", cell: (e) => e.route ?? "-", max: 28 },
  { label: "HITS", cell: (e) => whole(e.hits), right: true },
  { label: "REASON", cell: (e) => e.reason ?? "", max: 32 },
];

async function security(io: Io, p: Parsed): Promise<void> {
  const days = intFlag(p.flags, "days", 30);
  const s = await io.get<SecurityPayload>(`/api/admin/security?days=${days}`);
  if (p.sub === "summary") {
    if (p.flags.json) return printJson(io, s.counts);
    const rows = Object.entries(s.counts).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    if (!rows.length) return io.print("No security event in this window.", "muted");
    return io.print(table([{ label: "KIND", cell: (r: [string, number]) => r[0] }, { label: `LAST ${days} DAYS`, cell: (r) => whole(r[1]), right: true }], rows), "table");
  }
  if (!s.migrated) return io.print("The event list needs migration 20261203000000_security_core.", "error");
  if (p.sub === "ips") {
    return printRows(io, p, s.ips, [
      { label: "ADDRESS", cell: (r) => (r.ip === s.you ? `${r.ip} (you)` : r.ip) },
      { label: "HITS", cell: (r) => whole(r.hits), right: true },
      { label: "SUSPICIOUS", cell: (r) => whole(r.suspicious), right: true },
      { label: "ACCOUNTS", cell: (r) => whole(r.accounts), right: true },
      { label: "LAST", cell: (r) => when(r.lastAt) },
      { label: "COUNTRY", cell: (r) => r.country ?? "-" },
      { label: "BLOCKED", cell: (r) => (r.blocked ? "yes" : "no") },
      { label: "TOP", cell: (r) => r.top.join(", "), max: 40 },
    ], { empty: "No address in the last 30 days." });
  }
  const kind = textFlag(p.flags, "kind");
  const rows = s.recent.filter((e) => (p.sub === "probes" ? PROBES.has(e.kind) : !kind || e.kind === kind));
  printRows(io, p, rows, EVENT_COLUMNS, { empty: p.sub === "probes" ? "No probe or suspicious request among the newest 200 events." : "No event matches." });
}

async function blocks(io: Io, p: Parsed): Promise<void> {
  const s = await io.get<SecurityPayload>("/api/admin/security?days=30");
  if (!s.migrated) return io.print("Blocks need migration 20261203000000_security_core.", "error");
  const rows = p.flags.all ? s.blocks : s.blocks.filter((b) => b.live);
  printRows(io, p, rows, [
    { label: "ID", cell: (b) => String(b.id), right: true },
    { label: "TARGET", cell: (b) => b.target },
    { label: "SOURCE", cell: (b) => b.source },
    { label: "SINCE", cell: (b) => when(b.createdAt) },
    { label: "ENDS", cell: (b) => (b.liftedAt ? `lifted ${when(b.liftedAt)}` : b.expiresAt ? when(b.expiresAt) : "until lifted") },
    { label: "STATE", cell: (b) => (b.live ? "live" : "ended") },
    { label: "REASON", cell: (b) => b.reason, max: 36 },
  ], { empty: p.flags.all ? "No block in the last 30 days." : "No live block. blocks --all shows the ones that ended." });
}

// Money and figures ----------------------------------------------------------------------------

function modelTable(c: CostPayload): string {
  const rows = [...c.byModel, { model: "Total", ...c.total }];
  return table([
    { label: "MODEL", cell: (m: (typeof rows)[number]) => m.model || "Unnamed", max: 32 },
    { label: "REQUESTS", cell: (m) => whole(m.requests), right: true },
    { label: "INPUT", cell: (m) => compact(m.inputTokens), right: true },
    { label: "OUTPUT", cell: (m) => compact(m.outputTokens), right: true },
    { label: "COST", cell: (m) => dollars(m.costMicros), right: true },
  ], rows);
}

async function spend(io: Io, p: Parsed): Promise<void> {
  const ranges = p.sub === "today" ? ["today"] : p.sub === "month" ? ["month"] : ["today", "month"];
  const got = await Promise.all(ranges.map((r) => io.get<CostPayload>(`/api/admin/cost?range=${r}`)));
  if (p.flags.json) return printJson(io, Object.fromEntries(ranges.map((r, i) => [r, { total: got[i].total, byModel: got[i].byModel }])));
  got.forEach((c, i) => {
    if (i) io.print("");
    io.print(ranges[i] === "today" ? `Today (UTC): ${dollars(c.todayMicros)}, yesterday ${dollars(c.yesterdayMicros)}.` : `This month: ${dollars(c.monthMicros)}, the same days last month ${dollars(c.lastSameDaysMicros)}.`, "muted");
    io.print(c.byModel.length ? modelTable(c) : "No AI spend yet.", c.byModel.length ? "table" : "muted");
  });
}

const limitText = (m: number | null) => (m === null ? "none" : dollars(m));

async function limits(io: Io, p: Parsed): Promise<void> {
  const l = await io.get<LimitsPayload>("/api/admin/limits");
  if (p.sub === "set") {
    const raw = p.args[0].trim().replace(/^\$/, "");
    if (!/^\d{1,6}(\.\d{1,2})?$/.test(raw)) fail("Type the ceiling in dollars, such as 10 or 12.50.");
    const micros = Math.round(Number(raw) * 100) * 10_000;
    if (micros === l.ceiling.micros) return io.print(`The ceiling is already ${dollars(micros)}.`, "muted");
    if (!(await io.confirm([`Set the monthly AI ceiling every account has from ${dollars(l.ceiling.micros)} to ${dollars(micros)}.`, `${whole(l.ceiling.reached)} accounts have reached the current one this month. It applies from the next AI call.`]))) return;
    return report(io, await io.actions.setSpendCeiling(form({ ceiling: raw })));
  }
  if (p.flags.json) return printJson(io, l);
  io.print(
    pairs([
      ["Monthly ceiling", `${dollars(l.ceiling.micros)}${l.ceiling.stored ? "" : " (the default)"}${l.ceiling.enforced ? "" : ", not yet enforced: run migration 20261203200000_spend_cap"}`],
      ["Reached this month", `${whole(l.ceiling.reached)} accounts, ${whole(l.ceiling.near)} past 80%`],
      ["Accounts", `${whole(l.accounts)}, ${whole(l.firstBuildsUsed)} past their free first build`],
      ["Own limits", `monthly ${whole(l.overrides.monthly)}, daily ${whole(l.overrides.daily)}, first build ${whole(l.overrides.first_build)}, lifetime ${whole(l.overrides.lifetime)}`],
    ]),
  );
  io.print("");
  io.print(table([
    { label: "PLAN", cell: (r: LimitsPayload["plans"][number]) => `${r.name} (${r.id})` },
    { label: "MONTHLY", cell: (r) => dollars(r.monthlyLimitMicros), right: true },
    { label: "DAILY", cell: (r) => limitText(r.dailyLimitMicros), right: true },
    { label: "FIRST BUILD", cell: (r) => dollars(r.firstBuildLimitMicros), right: true },
    { label: "LIFETIME", cell: (r) => limitText(r.lifetimeLimitMicros), right: true },
  ], l.plans), "table");
}

async function stats(io: Io, p: Parsed): Promise<void> {
  const s = await io.get<StatisticsPayload>("/api/admin/statistics");
  if (p.flags.json) return printJson(io, s.totals);
  const t = s.totals;
  io.print(
    pairs([
      ["Accounts", whole(t.accounts)],
      ["Organizations", whole(t.organizations)],
      ["AI requests", whole(t.requests)],
      ["AI tokens used", compact(t.tokensUsed)],
      ["Tokens saved", compact(t.tokensSaved)],
      ["AI spend", dollars(t.costMicros)],
      ["Memories", t.memories === null ? "-" : whole(t.memories)],
      ["Chats saved", t.chats === null ? "-" : whole(t.chats)],
      ["Context imports", whole(t.contextImports)],
      ["Transfers", whole(t.transfers)],
      ["Extractions", whole(t.extractions)],
      ["Cori chats", whole(t.coriChats)],
      ["Action runs", whole(t.actionRuns)],
      ["Storage", bytes(t.storageBytes)],
    ]),
  );
}

const growthRate = (g: number | null) => (g === null ? "-" : `${g >= 0 ? "+" : ""}${(g * 100).toFixed(1)}%`);
const hours = (s: number) => (s >= 3600 ? `${compact(Math.round(s / 3600))} hours` : `${Math.round(s / 60)} minutes`);

async function growth(io: Io, p: Parsed): Promise<void> {
  const range = textFlag(p.flags, "range") ?? "30d";
  const g = await io.get<GrowthPayload>(`/api/admin/growth?range=${range}`);
  if (g.needsMigration) return io.print("Growth needs migration 20261210000000_growth.", "error");
  if (p.flags.json) return printJson(io, g.summary);
  const s = g.summary;
  io.print(
    pairs([
      ["Range", `${s.from} to ${s.to}`],
      ["Users", `${whole(s.usersTotal)} (${whole(s.usersAtStart)} at the start)`],
      ["New users", whole(s.newUsers)],
      ["Week over week", `${growthRate(s.week.growth)} (${whole(s.week.newUsers)} against ${whole(s.week.previous)})`],
      ["Month over month", `${growthRate(s.thisMonth.growth)} (${whole(s.thisMonth.newUsers)} against ${whole(s.thisMonth.sameDaysLastMonth)} the same days last month)`],
      ["Compound monthly", growthRate(s.compound.rate)],
      ["Activation", `${pct(s.activation.rate)} (${whole(s.activation.activated)} of ${whole(s.activation.eligible)})`],
      ["DAU, WAU, MAU", `${whole(s.active.dau)}, ${whole(s.active.wau)}, ${whole(s.active.mau)} (DAU/MAU ${pct(s.active.dauMau)})`],
      ["Invites", `${whole(s.invites.created)} made, ${whole(s.invites.opened)} opened, ${whole(s.invites.redeemed)} redeemed`],
      ["Referrals", `${whole(s.referrals.signups)} sign ups, ${whole(s.referrals.qualified)} qualified, ${whole(s.referrals.rewards)} rewarded, ${dollars(s.referrals.creditPaidMicros)} credit`],
      ["Usage", `${whole(s.usage.chatsSaved)} chats saved, ${whole(s.usage.memoriesBuilt)} builds, ${whole(s.usage.contextImports)} imports, ${whole(s.usage.transfers)} transfers`],
      ["AI tokens", `${compact(s.tokens.ai)} for ${dollars(s.tokens.aiCostMicros)}`],
      ["Tokens saved", compact(s.tokens.saved)],
      ["Time saved", hours(s.tokens.timeSavedSeconds)],
    ]),
  );
}

async function retention(io: Io, p: Parsed): Promise<void> {
  const range = textFlag(p.flags, "range") ?? "30d";
  const r = await io.get<RetentionPayload>(`/api/admin/retention?range=${range}&weeks=8`);
  if (r.needsMigration) return io.print("Retention needs migration 20261210000000_growth.", "error");
  if (p.flags.json) return printJson(io, r.summary);
  const s = r.summary;
  const day = (d: typeof s.d1) => `${pct(d.rate)} (${whole(d.kept)} of ${whole(d.eligible)})`;
  io.print(
    pairs([
      ["Range", `${s.from} to ${s.to}`],
      ["D1, D7, D30", `${day(s.d1)}, ${day(s.d7)}, ${day(s.d30)}`],
      ["Installs kept 1, 7, 30 days", `${pct(s.installs.kept1.rate)}, ${pct(s.installs.kept7.rate)}, ${pct(s.installs.kept30.rate)}`],
      ["Installs with an account", `${pct(s.installs.withAccountRate)} (${whole(s.installs.withAccount)} of ${whole(s.installs.made)})`],
      ["Uninstalls", `${whole(s.uninstalls.count)}, rate ${pct(s.uninstalls.rate)}`],
      ["Joins against losses", `${whole(s.joins)} joined, ${whole(s.deleted)} deleted, ${whole(s.churned)} went inactive, ${whole(s.resurrected)} came back`],
      ["Quick ratio", s.quickRatio === null ? "-" : s.quickRatio.toFixed(2)],
      ["First memory", `${pct(s.firstMemory.share)} built one, median ${s.firstMemory.medianHours === null ? "-" : `${s.firstMemory.medianHours.toFixed(1)} hours`}`],
      ["Memory backup on", pct(s.backup.syncShare)],
    ]),
  );
}

async function database(io: Io, p: Parsed): Promise<void> {
  const d = await io.get<DatabasePayload>("/api/admin/database");
  printRows(io, p, [...d.tables].sort((a, b) => b.bytes - a.bytes), [
    { label: "TABLE", cell: (t) => `${t.schema}.${t.name}`, max: 40 },
    { label: "ROWS", cell: (t) => whole(t.rows), right: true },
    { label: "SIZE", cell: (t) => bytes(t.bytes), right: true },
    { label: "RLS", cell: (t) => (t.rls ? "on" : "OFF") },
    { label: "POLICIES", cell: (t) => whole(t.policies), right: true },
  ]);
}

interface LockPayload {
  on: boolean;
  changedAt: string | null;
  stored: boolean;
}

async function lock(io: Io, p: Parsed): Promise<void> {
  const l = await io.get<LockPayload>("/api/admin/invite-lock");
  if (p.sub === "on" || p.sub === "off") {
    const on = p.sub === "on";
    if (l.on === on) return io.print(`Invite only is already ${p.sub}.`, "muted");
    const lines = on
      ? ["Turn invite only on: new accounts need a live personal invite, from its link or its code.", "A referral alone is not enough. Existing accounts keep signing in and using Coere."]
      : ["Turn invite only off: anyone with Coere installed can make an account again.", "Invites and referrals keep working."];
    if (!(await io.confirm(lines))) return;
    return report(io, await io.actions.setInviteLock(on, true));
  }
  if (p.flags.json) return printJson(io, l);
  const since = l.changedAt ? ` since ${when(l.changedAt)}` : l.stored ? "" : " (never changed)";
  io.print(`Invite only is ${l.on ? "on" : "off"}${since}.`);
  io.print(l.on ? "New accounts need a personal invite link. lock off turns it off." : "Anyone with Coere installed can make an account. lock on turns invite only on.", "muted");
}

/** dev on|off <account>: makes an account a developer account or an ordinary one, after y, as the switch on its page does. */
async function dev(io: Io, p: Parsed): Promise<void> {
  const on = p.sub === "on";
  const a = await resolveAccount(io, p.args[0] ?? "");
  const detail = await io.get<UserDetailPayload>(`/api/admin/users/${enc(a.id)}`);
  if (detail.user.developer === null) return io.print("Developer accounts need the dev round's SQL (file 16). Run it, then try again.", "error");
  if (detail.user.developer === on) return io.print(`${who(a)} is already ${on ? "a developer account" : "an ordinary account"}.`, "muted");
  const lines = on
    ? [`Make ${who(a)} a developer account.`, "Its extension shows API cost, speed and run details the next time its dashboard opens."]
    : [`Make ${who(a)} an ordinary account.`, "Its extension hides the developer views the next time its dashboard opens."];
  if (!(await io.confirm(lines))) return;
  report(io, await io.actions.setDeveloper(a.id, on));
}

async function launch(io: Io, p: Parsed): Promise<void> {
  const l = await io.get<Record<string, { at: string; show: boolean; saved: boolean; updatedAt: string | null }>>("/api/admin/launch");
  if (p.flags.json) return printJson(io, l);
  io.print(table([
    { label: "PRODUCT", cell: (r: [string, (typeof l)[string]]) => r[0] },
    { label: "LAUNCH", cell: (r) => (r[1].at ? when(r[1].at) : "-") },
    { label: "SHOWN", cell: (r) => (r[1].show ? "yes" : "no") },
    { label: "SAVED", cell: (r) => (r[1].saved ? `yes, ${when(r[1].updatedAt)}` : "the default") },
  ], Object.entries(l)), "table");
}

async function whoami(io: Io): Promise<void> {
  const s = await io.get<{ role: string; expiresAt: string | null; address: string | null }>("/api/admin/session");
  io.print(pairs([["Signed in as", "the coere.ai admin"], ["Session ends", when(s.expiresAt)], ["Your address", s.address ?? "unknown"]]));
}

/** export pdf|xlsx: every metric of the chosen pages and range, as a file the browser saves. */
async function exportFile(io: Io, p: Parsed): Promise<void> {
  let format: "pdf" | "xlsx" = p.sub === "xlsx" ? "xlsx" : "pdf";
  if (p.sub === "all") {
    const f = (p.args[0] ?? "").toLowerCase();
    if (f !== "pdf" && f !== "xlsx") return io.print("export all: pick pdf or xlsx. Try export all pdf --range 30d.", "error");
    format = f;
  }
  const range = textFlag(p.flags, "range") ?? "30d";
  const page = p.sub === "all" ? "all" : (textFlag(p.flags, "page") ?? "all");
  io.print(`Making the ${format === "pdf" ? "PDF" : "spreadsheet"} of ${page === "all" ? "everything every admin page shows" : page} for ${range}.`, "muted");
  const got = await io.download(`/api/admin/export?format=${format}&page=${enc(page)}&range=${enc(range)}`);
  io.print(`Saved ${got.name}, ${bytes(got.bytes)}.`, "ok");
}

// The dispatcher -------------------------------------------------------------------------------

/** Runs one line. Errors print plainly; nothing thrown reaches the screen as a stack. */
export async function runLine(io: Io, line: string): Promise<void> {
  const r = parse(line);
  if (!r.ok) return io.print(r.error, "error");
  if (!r.parsed) return;
  const p = r.parsed;
  try {
    switch (p.command) {
      case "ls":
        return io.print(listing(io.width), "table");
      case "help": {
        if (!p.args[0]) {
          io.print(listing(io.width), "table");
          return io.print("help <command> shows how to use one. Tab completes. Times are in your own time zone.", "muted");
        }
        const h = helpFor(p.args[0].toLowerCase());
        return io.print(h ?? `help: no command ${p.args[0]}. Type ls to list the commands.`, h ? "out" : "error");
      }
      case "clear":
        return io.clear();
      case "exit":
        return io.close();
      case "whoami":
        return await whoami(io);
      case "users":
        if (p.sub === "search") return await usersSearch(io, p);
        if (p.sub === "show") return await usersShow(io, p);
        if (p.sub === "plan") return await usersPlan(io, p);
        if (p.sub === "revoke-devices") return await usersRevoke(io, p);
        if (p.sub === "delete") return await usersDelete(io, p);
        return await usersList(io, p);
      case "memory":
        if (p.sub !== "reset") return io.print("memory: try memory reset <email|id|username>.", "error");
        return await memoryReset(io, p);
      case "reset":
        if (p.sub !== "all") return io.print("reset: try reset all <email|id|username>.", "error");
        return await resetAll(io, p);
      case "emails":
        return await emails(io, p);
      case "orgs":
        return await orgs(io, p);
      case "interested":
        return await interested(io, p);
      case "invites":
        return await invites(io, p);
      case "inbox":
        return await inbox(io, p);
      case "access":
        return await access(io, p);
      case "hiring":
        return await hiring(io, p);
      case "referrals":
        return await referrals(io, p);
      case "security":
        return await security(io, p);
      case "blocks":
        return await blocks(io, p);
      case "block":
        return await block(io, p);
      case "unblock":
        return await unblock(io, p);
      case "spend":
        return await spend(io, p);
      case "limits":
        return await limits(io, p);
      case "stats":
        return await stats(io, p);
      case "growth":
        return await growth(io, p);
      case "retention":
        return await retention(io, p);
      case "database":
        return await database(io, p);
      case "export":
        if (!p.sub) return io.print("export: pick pdf or xlsx. Try export pdf --range 30d.", "error");
        return await exportFile(io, p);
      case "launch":
        return await launch(io, p);
      case "lock":
        return await lock(io, p);
      case "dev":
        return await dev(io, p);
    }
  } catch (err) {
    io.print(err instanceof Error && err.message ? err.message : "That did not work. Try again in a minute.", "error");
  }
}

/** The choices a double Tab prints, in columns that fit the screen. */
export function choiceColumns(options: readonly string[], width: number): string {
  return columns(options, width);
}
