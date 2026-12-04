/**
 * The terminal's Requests commands (docs/admin.md 2.3): `inbox`, `access`
 * and `hiring`. Reads go to the tabs' own data routes; approving and
 * declining go through the Access page's server actions, after the
 * terminal prints what will happen and the admin answers y. Kept apart
 * from run.ts so the tests drive it with the same stand ins.
 */

import type { AdminResult } from "@/lib/admin/action";
import type { AccessPayload, HiringPayload, InboxPayload } from "@/lib/admin/requests";
import { ACCESS_STATUS_LABEL, CONTACT_STATUS_LABEL, HIRING_STATUS_LABEL, inviteWord, TOPIC_LABEL, type AccessRow } from "@/lib/admin/requests-rows";

import type { Parsed } from "./parse";
import { intFlag, textFlag } from "./parse";
import { paginate, table, when, type Column } from "./table";

/** What these commands need of the terminal: the routes, the two actions, the question and the screen. */
export interface RequestsIo {
  get<T>(path: string): Promise<T>;
  actions: {
    approveAccess(ids: number[], o: { months?: number | null; via?: string }): Promise<AdminResult>;
    declineAccess(ids: number[], o: { email?: boolean; via?: string }): Promise<AdminResult>;
  };
  confirm(lines: string[]): Promise<boolean>;
  print(text: string, tone?: "out" | "table" | "error" | "muted" | "ok"): void;
}

const fail = (msg: string): never => {
  throw new Error(msg);
};
const MIGRATION = "Requests need migration 20261211000000_admin_round.";

function printRows<T>(io: RequestsIo, p: Parsed, all: readonly T[], cols: readonly Column<T>[], empty: string): void {
  const paged = paginate(all, intFlag(p.flags, "limit", 20), intFlag(p.flags, "page", 1));
  if (p.flags.json === true) return io.print(JSON.stringify(paged.rows, null, 2));
  if (!paged.total) return io.print(empty, "muted");
  io.print(table(cols, paged.rows), "table");
  io.print(paged.footer, "muted");
}

const report = (io: RequestsIo, r: AdminResult) => (r.ok ? io.print(r.notice, "ok") : io.print(r.error, "error"));
const idOf = (raw: string | undefined): number | null => (raw && /^[1-9]\d{0,15}$/.test(raw) ? Number(raw) : null);

// inbox ---------------------------------------------------------------------------------------

export async function inbox(io: RequestsIo, p: Parsed): Promise<void> {
  const d = await io.get<InboxPayload>("/api/admin/inbox");
  if (d.needsMigration) fail(MIGRATION);
  if (p.sub === "show") {
    const id = idOf(p.args[0]);
    const r = d.rows.find((x) => x.id === id) ?? fail(`No contact request ${p.args[0] ?? ""}. Use inbox list for the numbers.`);
    io.print(`#${r.id} from ${r.name} <${r.email}>${r.company ? `, ${r.company}` : ""}`);
    io.print(`${TOPIC_LABEL[r.topic] ?? r.topic}, ${CONTACT_STATUS_LABEL[r.status]}, ${when(r.createdAt)}`, "muted");
    return io.print(r.message);
  }
  const status = textFlag(p.flags, "status") ?? "open";
  const rows = d.rows.filter((r) => (status === "all" ? true : status === "open" ? r.status !== "archived" : r.status === status));
  printRows(io, p, rows, [
    { label: "ID", cell: (r) => String(r.id), right: true },
    { label: "FROM", cell: (r) => r.name, max: 22 },
    { label: "EMAIL", cell: (r) => r.email, max: 30 },
    { label: "TOPIC", cell: (r) => TOPIC_LABEL[r.topic] ?? r.topic },
    { label: "STATUS", cell: (r) => CONTACT_STATUS_LABEL[r.status] },
    { label: "RECEIVED", cell: (r) => when(r.createdAt) },
    { label: "MESSAGE", cell: (r) => r.message.split("\n")[0] ?? "", max: 40 },
  ], "No contact requests here. inbox --status all lists every one.");
  if (!p.flags.json && rows.length) io.print("inbox show <id> prints one. Reply and status are on the Inbox page.", "muted");
}

// access --------------------------------------------------------------------------------------

/** One request named by its number or its email. */
function findRequest(rows: AccessRow[], raw: string | undefined): AccessRow {
  const q = (raw ?? "").trim().toLowerCase();
  if (!q) fail("Name the request: its number or its email.");
  const id = idOf(q);
  const hit = rows.find((r) => r.id === id || r.email === q);
  return hit ?? fail(`No access request for ${raw}. Use access list --status all.`);
}

export async function access(io: RequestsIo, p: Parsed): Promise<void> {
  const d = await io.get<AccessPayload>("/api/admin/access");
  if (d.needsMigration) fail(MIGRATION);
  const now = Date.now();
  if (p.sub === "approve") {
    const r = findRequest(d.rows, p.args[0]);
    const raw = textFlag(p.flags, "months");
    const months = raw ? Number(raw) : null;
    const plan = months ? `Coere Premium, free ${months} ${months === 1 ? "month" : "months"}` : "Coere Premium, free for good";
    const live = r.invite && inviteWord(r.invite, now) === "Invite sent";
    const lines = [
      `Approve ${r.name} <${r.email}>${r.status === "approved" ? " again" : ""}.`,
      live ? "Their invite still works, so the same link is emailed again." : `A personal invite is made (${plan}, the link works 30 days for one account) and emailed to them.`,
    ];
    if (!(await io.confirm(lines))) return;
    return report(io, await io.actions.approveAccess([r.id], { months, via: "terminal" }));
  }
  if (p.sub === "decline") {
    const r = findRequest(d.rows, p.args[0]);
    if (r.status === "declined") return io.print(`${r.name} was already declined.`, "muted");
    const email = p.flags.email === true;
    if (!(await io.confirm([`Decline ${r.name} <${r.email}>.`, email ? "They get a short email saying so." : "Nothing is sent."]))) return;
    return report(io, await io.actions.declineAccess([r.id], { email, via: "terminal" }));
  }
  const status = textFlag(p.flags, "status") ?? "pending";
  const rows = d.rows.filter((r) => status === "all" || r.status === status);
  printRows(io, p, rows, [
    { label: "ID", cell: (r) => String(r.id), right: true },
    { label: "NAME", cell: (r) => r.name, max: 22 },
    { label: "EMAIL", cell: (r) => r.email, max: 30 },
    { label: "COMPANY", cell: (r) => r.company ?? "-", max: 20 },
    { label: "STATUS", cell: (r) => ACCESS_STATUS_LABEL[r.status] },
    { label: "INVITE", cell: (r) => inviteWord(r.invite, now) || "-" },
    { label: "ASKED", cell: (r) => when(r.createdAt) },
  ], status === "pending" ? "No requests are waiting." : "No access requests here.");
}

// hiring --------------------------------------------------------------------------------------

export async function hiring(io: RequestsIo, p: Parsed): Promise<void> {
  const d = await io.get<HiringPayload>("/api/admin/hiring");
  if (d.needsMigration) fail(MIGRATION);
  const role = textFlag(p.flags, "role") ?? "all";
  const status = textFlag(p.flags, "status") ?? "all";
  const rows = d.rows.filter((r) => (role === "all" || r.role === role) && (status === "all" || r.status === status));
  printRows(io, p, rows, [
    { label: "ID", cell: (r) => String(r.id), right: true },
    { label: "NAME", cell: (r) => r.name, max: 22 },
    { label: "EMAIL", cell: (r) => r.email, max: 30 },
    { label: "ROLE", cell: (r) => r.roleTitle },
    { label: "STATUS", cell: (r) => HIRING_STATUS_LABEL[r.status] },
    { label: "RESUME", cell: (r) => r.resumeType },
    { label: "APPLIED", cell: (r) => when(r.createdAt) },
  ], "No applications here.");
  if (!p.flags.json && rows.length) io.print("Resumes, notes and status are on the Hiring page.", "muted");
}
