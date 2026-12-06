"use client";

import Link from "next/link";
import { useState } from "react";

import { browserLabel, eventText, groupText, kindWord, placeLabel, type DevCount, type DevEvent, type DevGroup, type DevStatus } from "@/lib/admin/dev-rows";
import { ago, day, whole } from "@/lib/dashboard/format";
import { MoreMenu, PlusMinus, useShowMore } from "@/stats/panel/parts";
import { EmptyCard } from "@/stats/panel/ui";
import { Avatar } from "@/site/ui/avatar";

const quiet = "text-[12px] text-[color:var(--color-muted)]";
const linkClass = "text-[color:var(--color-ink)] underline decoration-[color:var(--color-muted-soft)] underline-offset-[3px] hover:decoration-[color:var(--color-ink)]";
const DOT: Record<DevStatus, string> = { open: "var(--color-negative)", resolved: "var(--color-muted-soft)" };
// The figures' columns, kept the same in the head and every row so they line up. A report's third column names who, so it is wider.
const GROUP_COLS = "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 sm:grid-cols-[minmax(0,1fr)_4rem_4rem_7.5rem_3.5rem]";
const EVENT_COLS = "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 sm:grid-cols-[minmax(0,1fr)_4rem_9rem_7.5rem_3.5rem]";

function Dot({ status }: { status: DevStatus }) {
  const label = status === "open" ? "Open" : "Resolved";
  return <span role="img" aria-label={label} title={label} className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: DOT[status] }} />;
}

function Fact({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : undefined}>
      <dt className={quiet}>{label}</dt>
      <dd className="mt-0.5 text-[13px] break-words text-[color:var(--color-ink)]">{children}</dd>
    </div>
  );
}

function Counts({ items }: { items: DevCount[] }) {
  if (!items.length) return <span className="text-[color:var(--color-muted)]">None</span>;
  return (
    <span className="flex flex-col gap-0.5">
      {items.map((c) => (
        <span key={c.label} className="flex justify-between gap-3">
          <span className="truncate">{c.label}</span>
          <span className="text-[color:var(--color-muted)] tabular-nums">{whole(c.n)}</span>
        </span>
      ))}
    </span>
  );
}

/** The whole message, which the row cuts to one line: on a phone always, on a wide screen when it is long. */
function FullMessage({ text }: { text: string }) {
  return <p className={`text-[13px] break-words text-[color:var(--color-ink)] ${text.length > 110 ? "" : "sm:hidden"}`}>{text}</p>;
}

function Stack({ text }: { text: string | null }) {
  if (!text) return <p className={quiet}>No stack was reported.</p>;
  return (
    <pre className="overflow-x-auto rounded-lg px-3 py-2.5 font-mono text-[12px] leading-relaxed text-[color:var(--color-muted)]" style={{ background: "var(--color-canvas-soft)" }}>
      {text}
    </pre>
  );
}

/** An account by its username, linked to its page, or Anonymous. */
function Who({ userId, username, avatarUrl }: { userId: string | null; username: string | null; avatarUrl?: string | null }) {
  if (!userId) return <span className="text-[color:var(--color-muted)]">Anonymous</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 align-middle">
      <Avatar src={avatarUrl} name={username} size={18} tone="admin" />
      <Link href={`/admin/users/${userId}`} className={linkClass} onClick={(e) => e.stopPropagation()}>
        {username ?? "An account"}
      </Link>
    </span>
  );
}

function GroupDetails({ g, id }: { g: DevGroup; id: string }) {
  return (
    <div id={id} className="space-y-5 pr-4 pb-5 pl-4 sm:pl-9">
      <FullMessage text={g.message} />
      <Stack text={g.stack} />
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        <Fact label="Kind">{kindWord(g.kind)}</Fact>
        <Fact label="First seen">{day(g.firstSeen)}</Fact>
        <Fact label="Last seen">{ago(g.lastSeen)}</Fact>
        <Fact label="Fingerprint">
          <span className="font-mono text-[12px]">{g.fingerprint}</span>
        </Fact>
        <Fact label="Where">
          <Counts items={g.sources} />
        </Fact>
        <Fact label="Browsers">
          <Counts items={g.browsers} />
        </Fact>
        <Fact label="Versions">
          <Counts items={g.versions} />
        </Fact>
        <Fact label="Who">
          <span className="flex flex-col gap-0.5">
            {g.accounts.map((a) => (
              <span key={a.id} className="flex justify-between gap-3">
                <Who userId={a.id} username={a.username} avatarUrl={a.avatarUrl} />
                <span className="text-[color:var(--color-muted)] tabular-nums">{whole(a.n)}</span>
              </span>
            ))}
            {g.anonymous ? (
              <span className="flex justify-between gap-3">
                <span className="text-[color:var(--color-muted)]">Anonymous</span>
                <span className="text-[color:var(--color-muted)] tabular-nums">{whole(g.anonymous)}</span>
              </span>
            ) : null}
            {!g.accounts.length && !g.anonymous ? <span className="text-[color:var(--color-muted)]">None</span> : null}
          </span>
        </Fact>
      </dl>
      {g.recent.length ? (
        <div>
          <p className={`mb-1.5 ${quiet}`}>Recent</p>
          <ul className="text-[13px]">
            {g.recent.map((r, i) => (
              <li key={`${r.at}-${i}`} className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-baseline gap-x-4 border-t py-1.5 sm:grid-cols-[7.5rem_minmax(0,1fr)_minmax(0,12rem)_8rem]" style={{ borderColor: "var(--color-rule-subtle)" }}>
                <span className="whitespace-nowrap text-[color:var(--color-muted)]">{ago(r.at)}</span>
                <span className={`truncate ${r.source !== "extension" ? "font-mono text-[12px]" : ""}`}>{placeLabel(r.source, r.page)}</span>
                <span className="hidden truncate text-[color:var(--color-muted)] sm:block">{browserLabel(r.browser, r.os)}</span>
                <span className="truncate text-right">
                  <Who userId={r.userId} username={r.username} avatarUrl={r.avatarUrl} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function EventDetails({ e, id }: { e: DevEvent; id: string }) {
  return (
    <div id={id} className="space-y-5 pr-4 pb-5 pl-4 sm:pl-9">
      <FullMessage text={e.message} />
      <Stack text={e.stack} />
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        <Fact label="Kind">{kindWord(e.kind)}</Fact>
        <Fact label="Where">
          <span className={e.source !== "extension" ? "font-mono text-[12px]" : undefined}>{placeLabel(e.source, e.page)}</span>
        </Fact>
        <Fact label="Browser">{browserLabel(e.browser, e.os)}</Fact>
        <Fact label="Version">{e.appVersion ?? "Unknown"}</Fact>
        <Fact label="Who">
          <Who userId={e.userId} username={e.username} avatarUrl={e.avatarUrl} />
        </Fact>
        <Fact label="Times">{whole(e.repeats)}</Fact>
        <Fact label="Fingerprint">
          <span className="font-mono text-[12px]">{e.fingerprint}</span>
        </Fact>
      </dl>
    </div>
  );
}

interface Line {
  key: string;
  fingerprint: string;
  status: DevStatus;
  message: string;
  cameBack: boolean;
  count: string;
  /** Accounts for a group; the account or Anonymous for a report. */
  who: React.ReactNode;
  whoQuiet: boolean;
  last: string;
  copy: string;
  details: (id: string) => React.ReactNode;
}

/**
 * The list under the tiles: one line a group (or a report, with grouping
 * off), each a status dot (red open, grey resolved), the message on one
 * line, how many times, how many accounts (or who, for a report), and
 * when it was last seen.
 * Pressing a line opens its stack, places, browsers, versions and who;
 * the ... menu holds Resolve or Reopen, and Copy.
 */
export function DevList({
  grouped,
  groups,
  events,
  anyAtAll,
  pending,
  onStatus,
}: {
  grouped: boolean;
  groups: DevGroup[];
  events: DevEvent[];
  anyAtAll: boolean;
  pending: boolean;
  onStatus: (fingerprint: string, next: DevStatus) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const lines: Line[] = grouped
    ? groups.map((g) => ({
        key: g.fingerprint,
        fingerprint: g.fingerprint,
        status: g.status,
        message: g.message,
        cameBack: g.status === "open" && g.cameBackAt !== null,
        count: whole(g.count),
        who: whole(g.users),
        whoQuiet: g.users === 0,
        last: ago(g.lastSeen),
        copy: groupText(g),
        details: (id) => <GroupDetails g={g} id={id} />,
      }))
    : events.map((e) => ({
        key: `e${e.id}`,
        fingerprint: e.fingerprint,
        status: e.status,
        message: e.message,
        cameBack: false,
        count: whole(e.repeats),
        who: <Who userId={e.userId} username={e.username} avatarUrl={e.avatarUrl} />,
        whoQuiet: false,
        last: ago(e.at),
        copy: eventText(e),
        details: (id) => <EventDetails e={e} id={id} />,
      }));
  const { shown, more } = useShowMore(lines, 50);
  const COLS = grouped ? GROUP_COLS : EVENT_COLS;

  if (!lines.length) return <EmptyCard>{anyAtAll ? "No errors match these filters." : "Nothing has gone wrong."}</EmptyCard>;

  return (
    <>
      <div data-dev-list>
        <div className={`${COLS} py-2 pr-3 pl-4 text-[11px] font-medium tracking-wider text-[color:var(--color-muted)] uppercase`} aria-hidden>
          <span className="pl-5">{grouped ? "Error" : "Report"}</span>
          <span className="text-right">{grouped ? "Count" : "Times"}</span>
          <span className="hidden text-right sm:block">{grouped ? "Users" : "Who"}</span>
          <span className="hidden text-right sm:block">{grouped ? "Last seen" : "When"}</span>
          <span />
        </div>
        <ul className="space-y-2">
          {shown.map((l) => {
            const open = expanded === l.key;
            const detailsId = `dev-${l.key}-details`;
            const toggle = () => setExpanded(open ? null : l.key);
            return (
              <li key={l.key} className={`overflow-hidden rounded-xl border ${l.status === "resolved" ? "opacity-70" : ""}`} style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }} data-dev-row={l.status}>
                <div className={`group ${COLS} min-h-14 cursor-pointer py-2 pr-3 pl-4 transition-colors ${open ? "" : "hover:bg-[color:var(--color-canvas-soft)]"}`} onClick={toggle}>
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={open ? detailsId : undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle();
                    }}
                    className="flex min-w-0 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-muted)]"
                  >
                    <Dot status={l.status} />
                    <span className={`truncate text-[13px] ${l.status === "resolved" ? "text-[color:var(--color-muted)]" : "text-[color:var(--color-ink)]"}`} title={l.message}>
                      {l.message}
                    </span>
                    {l.cameBack ? (
                      <span className="shrink-0 text-[12px]" style={{ color: "var(--color-negative-soft)" }}>
                        Came back
                      </span>
                    ) : null}
                  </button>
                  <span className="text-right text-[13px] text-[color:var(--color-ink)] tabular-nums">{l.count}</span>
                  <span className={`hidden truncate text-right text-[13px] tabular-nums sm:block ${l.whoQuiet ? "text-[color:var(--color-muted-soft)]" : "text-[color:var(--color-ink)]"}`}>{l.who}</span>
                  <span className="hidden text-right text-[13px] whitespace-nowrap text-[color:var(--color-muted)] sm:block">{l.last}</span>
                  {/* The ... sits before the plus, so a fault can be resolved without opening it. */}
                  <span className="flex items-center justify-end gap-1.5">
                    <MoreMenu
                      label={`More for ${l.message.slice(0, 60)}`}
                      items={[
                        l.status === "open"
                          ? { label: grouped ? "Resolve" : "Resolve its group", disabled: pending, onSelect: () => onStatus(l.fingerprint, "resolved") }
                          : { label: grouped ? "Reopen" : "Reopen its group", disabled: pending, onSelect: () => onStatus(l.fingerprint, "open") },
                        {
                          label: copied === l.key ? "Copied" : "Copy",
                          onSelect: () =>
                            void navigator.clipboard.writeText(l.copy).then(
                              () => setCopied(l.key),
                              () => setCopied(null),
                            ),
                        },
                      ]}
                    />
                    <span aria-hidden className="text-[color:var(--color-ink)]">
                      <PlusMinus open={open} />
                    </span>
                  </span>
                </div>
                {open ? <div className="border-t" style={{ borderColor: "var(--color-rule-subtle)" }}>{l.details(detailsId)}</div> : null}
              </li>
            );
          })}
        </ul>
      </div>
      {more}
      <p className="sr-only" role="status" aria-live="polite">
        {copied ? "Copied." : ""}
      </p>
    </>
  );
}
