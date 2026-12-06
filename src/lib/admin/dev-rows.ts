/**
 * The Dev page's rows (docs/admin.md, Dev): admin_dev_errors's answer read
 * into typed groups and events, the filters, and what Copy all, Download
 * .txt and Export .json hand over. Pure and client safe, so the tests pin
 * every page action.
 *
 * A file or the clipboard never carries an account's id or username: only
 * how many accounts and anonymous visitors saw a fault.
 */

export type DevKind = "error" | "rejection" | "warning";
export type DevStatus = "open" | "resolved";
/** "server" keeps what the site's server recorded itself (source server). */
export type KindFilter = "all" | "errors" | "warnings" | "server";
export type DevSource = "site" | "extension" | "server";

export interface DevCount {
  label: string;
  n: number;
}

export interface DevAccount {
  id: string;
  username: string | null;
  /** The profile picture, added by the loader; null shows the initials. */
  avatarUrl?: string | null;
  n: number;
}

export interface DevEvent {
  id: number;
  fingerprint: string;
  at: string;
  kind: DevKind;
  message: string;
  stack: string | null;
  source: DevSource;
  page: string;
  browser: string | null;
  os: string | null;
  appVersion: string | null;
  userId: string | null;
  username: string | null;
  /** The profile picture, added by the loader; null shows the initials. */
  avatarUrl?: string | null;
  repeats: number;
  status: DevStatus;
}

export interface DevGroup {
  fingerprint: string;
  kind: DevKind;
  message: string;
  topFrame: string | null;
  status: DevStatus;
  firstSeen: string;
  lastSeen: string;
  resolvedAt: string | null;
  /** Set while the group is open again after a resolve. */
  cameBackAt: string | null;
  count: number;
  /** Distinct signed in accounts. */
  users: number;
  /** Events from visitors who were not signed in. */
  anonymous: number;
  stack: string | null;
  sources: DevCount[];
  /** True when the server recorded any of its events. */
  server: boolean;
  browsers: DevCount[];
  versions: DevCount[];
  accounts: DevAccount[];
  recent: Array<Omit<DevEvent, "id" | "fingerprint" | "kind" | "message" | "stack" | "status">>;
}

export interface DevPayload {
  today: { errors: number; warnings: number; signedIn: number; anonymous: number };
  openGroups: number;
  resolvedGroups: number;
  groups: DevGroup[];
  events: DevEvent[];
  needsMigration: boolean;
}

export const EMPTY_DEV: DevPayload = { today: { errors: 0, warnings: 0, signedIn: 0, anonymous: 0 }, openGroups: 0, resolvedGroups: 0, groups: [], events: [], needsMigration: false };

type Raw = Record<string, unknown>;
const rec = (v: unknown): Raw => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Raw) : {});
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.map(rec) : []);
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const kindOf = (v: unknown): DevKind => (v === "warning" || v === "rejection" ? v : "error");
const statusOf = (v: unknown): DevStatus => (v === "resolved" ? "resolved" : "open");
const sourceOf = (v: unknown): DevSource => (v === "extension" || v === "server" ? v : "site");

/** A place as the page names it: "extension console", "server /api/v1/cloud/app/call", or a site path as it is. */
export function placeLabel(source: DevSource, page: string): string {
  return source === "site" ? page : `${source} ${page}`;
}

/** A browser as the page names it: "Chrome on macOS". */
export function browserLabel(browser: string | null, os: string | null): string {
  if (!browser && !os) return "Unknown";
  return [browser ?? "Unknown", os].filter(Boolean).join(" on ");
}

function readRecent(r: Raw): DevGroup["recent"][number] {
  return {
    at: str(r.at) ?? "",
    source: sourceOf(r.source),
    page: str(r.page) ?? "/",
    browser: str(r.browser),
    os: str(r.os),
    appVersion: str(r.app_version),
    userId: str(r.user_id),
    username: str(r.username),
    repeats: Math.max(1, num(r.repeats)),
  };
}

/** admin_dev_errors's answer, every field checked. */
export function toDevPayload(raw: unknown): DevPayload {
  const d = rec(raw);
  const today = rec(d.today);
  return {
    today: { errors: num(today.errors), warnings: num(today.warnings), signedIn: num(today.signed_in), anonymous: num(today.anonymous) },
    openGroups: num(d.open_groups),
    resolvedGroups: num(d.resolved_groups),
    groups: list(d.groups).map((g) => ({
      fingerprint: str(g.fingerprint) ?? "",
      kind: kindOf(g.kind),
      message: str(g.message) ?? "Unknown error",
      topFrame: str(g.top_frame),
      status: statusOf(g.status),
      firstSeen: str(g.first_seen) ?? "",
      lastSeen: str(g.last_seen) ?? "",
      resolvedAt: str(g.resolved_at),
      cameBackAt: str(g.came_back_at),
      count: num(g.count),
      users: num(g.users),
      anonymous: num(g.anonymous),
      stack: str(g.stack),
      sources: list(g.sources).map((s) => ({ label: placeLabel(sourceOf(s.source), str(s.page) ?? "/"), n: num(s.n) })),
      server: list(g.sources).some((s) => s.source === "server"),
      browsers: list(g.browsers).map((b) => ({ label: browserLabel(str(b.browser), str(b.os)), n: num(b.n) })),
      versions: list(g.versions).map((v) => ({ label: str(v.version) ?? "Unknown", n: num(v.n) })),
      accounts: list(g.accounts).flatMap((a) => (str(a.id) ? [{ id: str(a.id)!, username: str(a.username), n: num(a.n) }] : [])),
      recent: list(g.recent).map(readRecent),
    })),
    events: list(d.events).map((e) => ({
      ...readRecent(e),
      id: num(e.id),
      fingerprint: str(e.fingerprint) ?? "",
      kind: kindOf(e.kind),
      message: str(e.message) ?? "Unknown error",
      stack: str(e.stack),
      status: statusOf(e.status),
    })),
    needsMigration: false,
  };
}

const kindFits = (kind: DevKind, f: KindFilter): boolean => f === "all" || f === "server" || (f === "warnings" ? kind === "warning" : kind !== "warning");

/** The groups the filters leave, in the reader's order (newest last seen first). */
export function filterGroups(groups: readonly DevGroup[], kind: KindFilter, status: DevStatus): DevGroup[] {
  return groups.filter((g) => kindFits(g.kind, kind) && (kind !== "server" || g.server) && g.status === status);
}

/** Every event the filters leave, by its group's status, newest first. */
export function filterEvents(events: readonly DevEvent[], kind: KindFilter, status: DevStatus): DevEvent[] {
  return events.filter((e) => kindFits(e.kind, kind) && (kind !== "server" || e.source === "server") && e.status === status);
}

/** A time as the files write it: "2026-12-04 14:03 UTC". */
export function utcStamp(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

const KIND_WORD: Record<DevKind, string> = { error: "Error", rejection: "Promise rejection", warning: "Warning" };
export const kindWord = (k: DevKind): string => KIND_WORD[k];

const counts = (items: readonly DevCount[]): string => items.map((c) => `${c.label} (${c.n})`).join(", ") || "None";
const indent = (text: string): string => text.split("\n").map((l) => `    ${l}`).join("\n");

/** One group as plain text: its state and message, then its figures, places, browsers and stack. */
export function groupText(g: DevGroup): string {
  const state = g.status === "resolved" ? "resolved" : g.cameBackAt ? "open, came back" : "open";
  const lines = [
    `[${state}] ${g.message}`,
    `  ${kindWord(g.kind)}. Seen ${g.count} times by ${g.users} ${g.users === 1 ? "account" : "accounts"} and ${g.anonymous} anonymous.`,
    `  First seen ${utcStamp(g.firstSeen)}. Last seen ${utcStamp(g.lastSeen)}.`,
    `  Where: ${counts(g.sources)}`,
    `  Browsers: ${counts(g.browsers)}`,
    `  Versions: ${counts(g.versions)}`,
    `  Fingerprint: ${g.fingerprint}`,
  ];
  if (g.stack) lines.push("  Stack:", indent(g.stack));
  return lines.join("\n");
}

/** One event as plain text. */
export function eventText(e: DevEvent): string {
  const who = e.userId ? "an account" : "anonymous";
  const lines = [
    `${utcStamp(e.at)} [${kindWord(e.kind).toLowerCase()}] ${e.message}`,
    `  ${placeLabel(e.source, e.page)}, ${browserLabel(e.browser, e.os)}, ${e.appVersion ?? "unknown version"}, ${who}${e.repeats > 1 ? `, ${e.repeats} times` : ""}.`,
  ];
  if (e.stack) lines.push(indent(e.stack));
  return lines.join("\n");
}

/** What a heading line says about the view: how many, which status, which kinds. */
function viewLine(n: number, noun: string, kind: KindFilter, status: DevStatus, now: string): string {
  if (kind === "server") return `Coere server errors, ${status}: ${n} ${noun}. Taken ${utcStamp(now)}.`;
  const kinds = kind === "all" ? "errors and warnings" : kind;
  return `Coere browser ${kinds}, ${status}: ${n} ${noun}. Taken ${utcStamp(now)}.`;
}

/** Copy all and Download .txt: the items on screen, as plain text. */
export function shownText(o: { grouped: boolean; groups: readonly DevGroup[]; events: readonly DevEvent[]; kind: KindFilter; status: DevStatus; now: string }): string {
  const head = o.grouped ? viewLine(o.groups.length, o.groups.length === 1 ? "group" : "groups", o.kind, o.status, o.now) : viewLine(o.events.length, o.events.length === 1 ? "event" : "events", o.kind, o.status, o.now);
  const body = o.grouped ? o.groups.map(groupText) : o.events.map(eventText);
  return [head, ...body].join("\n\n") + "\n";
}

/** Export .json: the same items, with no account id or username. */
export function shownJson(o: { grouped: boolean; groups: readonly DevGroup[]; events: readonly DevEvent[]; kind: KindFilter; status: DevStatus; now: string }): string {
  const view = { taken: o.now, kind: o.kind, status: o.status, grouped: o.grouped };
  const items = o.grouped
    ? o.groups.map((g) => ({
        fingerprint: g.fingerprint,
        status: g.status,
        cameBack: g.cameBackAt !== null,
        kind: g.kind,
        message: g.message,
        count: g.count,
        accounts: g.users,
        anonymous: g.anonymous,
        firstSeen: g.firstSeen,
        lastSeen: g.lastSeen,
        topFrame: g.topFrame,
        stack: g.stack,
        sources: g.sources,
        browsers: g.browsers,
        versions: g.versions,
      }))
    : o.events.map((e) => ({
        at: e.at,
        fingerprint: e.fingerprint,
        status: e.status,
        kind: e.kind,
        message: e.message,
        source: e.source,
        page: e.page,
        browser: e.browser,
        os: e.os,
        appVersion: e.appVersion,
        signedIn: e.userId !== null,
        repeats: e.repeats,
        stack: e.stack,
      }));
  return `${JSON.stringify({ ...view, items }, null, 2)}\n`;
}

/** The file's name: coere-browser-errors-2026-12-04.txt. */
export function devFileName(now: string, ext: "txt" | "json"): string {
  return `coere-browser-errors-${now.slice(0, 10)}.${ext}`;
}
