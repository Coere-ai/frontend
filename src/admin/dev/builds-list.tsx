"use client";

import { useCallback, useEffect, useState } from "react";

import { CLASS_WORD, costlyEmpty, failureClasses, failureLine, KIND_WORD, runText, runTone, stateLine, stepTime, type BuildRun, type BuildRunDetail, type RunTone } from "@/lib/admin/build-rows";
import { ago, day, dollars, whole } from "@/lib/dashboard/format";
import { MoreMenu, useShowMore } from "@/stats/panel/parts";
import { EmptyCard } from "@/stats/panel/ui";
import { Avatar } from "@/site/ui/avatar";

import { useAdminData } from "../use-admin-data";

const quiet = "text-[12px] text-[color:var(--color-muted)]";
const TONE: Record<RunTone, string> = {
  negative: "var(--color-negative)",
  warning: "var(--color-series-4)",
  active: "var(--color-chart)",
  positive: "var(--color-positive)",
  quiet: "var(--color-muted-soft)",
};
// The figures' columns, the same in the head and every row so they line up. On a phone: the run, its cost and the ... menu.
const COLS = "grid grid-cols-[minmax(0,1fr)_auto_2rem] items-center gap-x-4 md:grid-cols-[minmax(0,1fr)_7.5rem_3.5rem_4.5rem_4.5rem_8rem_6.5rem_2rem] xl:grid-cols-[minmax(0,1fr)_10rem_3.5rem_4.5rem_4.5rem_8rem_6.5rem_2rem]";

function Dot({ run }: { run: BuildRun }) {
  const label = stateLine(run);
  return <span role="img" aria-label={label} title={label} className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE[runTone(run)] }} />;
}

function Fact({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? "col-span-2" : ""}`}>
      <dt className={quiet}>{label}</dt>
      <dd className="mt-0.5 text-[13px] break-words text-[color:var(--color-ink)] tabular-nums">{children}</dd>
    </div>
  );
}

/**
 * A small table inside a run's details: a head and one line a row, same
 * columns. On a phone each row is its first cell over a quiet line of the
 * rest, each named by its head, so nothing scrolls or hides.
 */
function MiniTable({ cols, head, rows, empty }: { cols: string; head: string[]; rows: Array<{ key: string; cells: React.ReactNode[] }>; empty: string }) {
  if (!rows.length) return <p className={quiet}>{empty}</p>;
  return (
    <div className="text-[13px]">
      <div className={`hidden md:grid ${cols} gap-x-4 pb-1.5 ${quiet}`}>
        {head.map((h, i) => (
          <span key={h} className={i ? "text-right" : undefined}>
            {h}
          </span>
        ))}
      </div>
      {rows.map((r) => (
        <div key={r.key} className="border-t py-1.5" style={{ borderColor: "var(--color-rule-subtle)" }}>
          <div className={`hidden md:grid ${cols} items-baseline gap-x-4`}>
            {r.cells.map((c, i) => (
              <span key={i} className={`min-w-0 truncate ${i ? "text-right tabular-nums" : ""}`}>
                {c}
              </span>
            ))}
          </div>
          <div className="md:hidden">
            <div className="truncate">{r.cells[0]}</div>
            <div className={`mt-0.5 flex flex-wrap gap-x-3 tabular-nums ${quiet}`}>
              {r.cells.slice(1).map((c, i) =>
                c === "" ? null : (
                  <span key={i}>
                    {head[i + 1]} <span className="text-[color:var(--color-ink)]">{c}</span>
                  </span>
                ),
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function RunDetails({ run, id, onDetail }: { run: BuildRun; id: string; onDetail: (runId: string, d: BuildRunDetail) => void }) {
  const { data, error } = useAdminData<BuildRunDetail>(`/api/admin/builds/${run.id}`);
  // Copy takes the events too, once they are in.
  useEffect(() => {
    if (data) onDetail(run.id, data);
  }, [data, run.id, onDetail]);
  return (
    <div id={id} className="space-y-6 pr-4 pb-5 pl-4 md:pl-9">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-4">
        <Fact label="Kind">{KIND_WORD[run.kind]}</Fact>
        <Fact label="State">{stateLine(run)}</Fact>
        <Fact label="Started">{`${day(run.startedAt)}, ${ago(run.startedAt)}`}</Fact>
        <Fact label="Ended">{run.endedAt ? ago(run.endedAt) : "Not yet"}</Fact>
        <Fact label="Chats">{whole(run.chats)}</Fact>
        <Fact label="Jobs">{`${whole(run.jobsDone)} of ${whole(run.jobsPlanned)}`}</Fact>
        <Fact label="Failed / refused">{`${whole(run.jobsFailed)} / ${whole(run.jobsRefused)}`}</Fact>
        <Fact label="Memories added">{whole(run.memoriesAdded)}</Fact>
        <Fact label="Cost">{dollars(run.costMicros)}</Fact>
        <Fact label="Steps">{whole(run.steps)}</Fact>
        <Fact label="Failure classes" wide>
          {failureClasses(run.classes).length ? (
            failureClasses(run.classes)
              .map((f) => `${f.cls} ${whole(f.n)}`)
              .join(", ")
          ) : (
            <span className="text-[color:var(--color-muted)]">None</span>
          )}
        </Fact>
        <Fact label="Run" wide>
          <span className="font-mono text-[12px] break-all">{run.id}</span>
        </Fact>
      </dl>
      {error ? <p className={quiet}>{error}</p> : null}
      {!data && !error ? <p className={quiet}>Loading…</p> : null}
      {data?.needsMigration ? <p className={quiet}>Run migration 20261213000000_thin_v4 to read builds.</p> : null}
      {data && !data.needsMigration ? (
        <>
          <div>
            <p className={`mb-1.5 ${quiet}`}>Events by class</p>
            <MiniTable
              cols="grid-cols-[minmax(0,1fr)_3.5rem_5rem_6rem_6rem]"
              head={["Job, stage and class", "Count", "Status", "Stop reason", "Output tokens"]}
              empty="No events yet."
              rows={data.events.map((g, i) => ({
                key: `${g.jobKind}-${g.stage}-${g.class}-${g.stopReason}-${i}`,
                cells: [
                  <span key="w" title={CLASS_WORD[g.class]}>
                    <span className="text-[color:var(--color-muted)]">{`${g.jobKind} · ${g.stage} · `}</span>
                    <span
                      style={{
                        color: g.class === "ok" ? "var(--color-muted)" : TONE.negative,
                      }}
                    >
                      {g.class}
                    </span>
                  </span>,
                  whole(g.n),
                  g.statuses.length ? g.statuses.join(", ") : "",
                  g.stopReason ?? "",
                  g.maxOutputTokens !== null ? `${whole(g.maxOutputTokens)} max` : "",
                ],
              }))}
            />
          </div>
          <div>
            <p className={`mb-1.5 ${quiet}`}>Steps</p>
            <MiniTable
              cols="grid-cols-[3rem_minmax(0,1fr)_4rem_4rem_4.5rem_6rem]"
              head={["Step", "Took", "Jobs", "Calls", "Cost", "Ended by"]}
              empty="No steps yet."
              rows={data.steps.map((s) => ({
                key: String(s.seq),
                cells: [whole(s.seq), stepTime(s), `${whole(s.jobsDone)}${s.jobsFailed ? ` / ${whole(s.jobsFailed)}` : ""}`, whole(s.calls), dollars(s.costMicros), s.endReason ?? ""],
              }))}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}

/**
 * The Builds tab's list: one line a run, newest first. A status dot (red
 * for a failed run or one that cost money and saved nothing, amber while
 * it waits, blue while it runs, green when done), the account and the
 * kind, and on a wide screen the state, chats, memories added, cost, the
 * top failure class and when it started. A run that cost money and saved
 * no memory says Saved nothing beside the account. Pressing a line opens
 * its facts, its events by class and its steps; the ... menu holds Only
 * this account, Open the account and Copy. Never chat or model text.
 */
export function BuildsList({ runs, anyAtAll, onAccount }: { runs: BuildRun[]; anyAtAll: boolean; onAccount: (userId: string, name: string) => void }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, BuildRunDetail>>({});
  const remember = useCallback((runId: string, d: BuildRunDetail) => setDetails((all) => (all[runId] === d ? all : { ...all, [runId]: d })), []);
  const { shown, more } = useShowMore(runs, 50);

  if (!runs.length) return <EmptyCard>{anyAtAll ? "None match." : "No builds in this range."}</EmptyCard>;

  return (
    <>
      <div
        className="rounded-2xl border"
        style={{
          borderColor: "var(--color-border)",
          background: "var(--color-surface)",
        }}
        data-builds-list
      >
        <div className={`${COLS} border-b py-2.5 pr-2 pl-4 ${quiet}`} style={{ borderColor: "var(--color-rule-subtle)" }} aria-hidden>
          <span className="pl-5">Run</span>
          <span className="hidden text-right md:block">State</span>
          <span className="hidden text-right md:block">Chats</span>
          <span className="hidden text-right md:block">Memories</span>
          <span className="text-right">Cost</span>
          <span className="hidden text-right md:block">Failures</span>
          <span className="hidden text-right md:block">Started</span>
          <span />
        </div>
        <ul>
          {shown.map((r, n) => {
            const open = expanded === r.id;
            const detailsId = `build-${r.id}-details`;
            const toggle = () => setExpanded(open ? null : r.id);
            const last = n === shown.length - 1;
            const empty = costlyEmpty(r);
            const name = r.username ?? "An account";
            const fails = failureLine(r.classes);
            return (
              <li key={r.id} className={n ? "border-t" : undefined} style={{ borderColor: "var(--color-rule-subtle)" }} data-build-row={empty ? "empty" : r.state}>
                <div
                  className={`group ${COLS} min-h-12 cursor-pointer py-1.5 pr-2 pl-4 transition-colors hover:bg-[color:var(--color-canvas-soft)] ${last && !open ? "rounded-b-2xl" : ""}`}
                  onClick={toggle}
                >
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
                    <Dot run={r} />
                    <Avatar src={r.avatarUrl} name={r.username} size={18} tone="admin" />
                    <span className="truncate text-[13px] text-[color:var(--color-ink)]">{name}</span>
                    <span className="hidden shrink-0 text-[12px] text-[color:var(--color-muted)] sm:inline">{KIND_WORD[r.kind]}</span>
                    {empty ? (
                      <span className="shrink-0 text-[12px]" style={{ color: TONE.negative }}>
                        Saved nothing
                      </span>
                    ) : null}
                  </button>
                  <span className="hidden truncate text-right text-[13px] text-[color:var(--color-muted)] md:block" title={stateLine(r)}>
                    {stateLine(r)}
                  </span>
                  <span className="hidden text-right text-[13px] text-[color:var(--color-ink)] tabular-nums md:block">{whole(r.chats)}</span>
                  <span className={`hidden text-right text-[13px] tabular-nums md:block ${r.memoriesAdded ? "text-[color:var(--color-ink)]" : "text-[color:var(--color-muted-soft)]"}`}>
                    {whole(r.memoriesAdded)}
                  </span>
                  <span className="text-right text-[13px] text-[color:var(--color-ink)] tabular-nums">{dollars(r.costMicros)}</span>
                  <span
                    className={`hidden truncate text-right font-mono text-[12px] md:block ${fails ? "text-[color:var(--color-ink)]" : "text-[color:var(--color-muted-soft)]"}`}
                    title={fails || "No failures"}
                  >
                    {fails || "None"}
                  </span>
                  <span className="hidden text-right text-[13px] whitespace-nowrap text-[color:var(--color-muted)] md:block">{ago(r.startedAt)}</span>
                  {/* The ... shows while the row is hovered or focused, while open, and always on a phone width or where nothing hovers. */}
                  <span
                    className="flex justify-end opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 has-[[aria-expanded=true]]:opacity-100 max-md:opacity-100 [@media(hover:none)]:opacity-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <MoreMenu
                      label={`More for the run of ${name}`}
                      items={[
                        {
                          label: "Only this account",
                          onSelect: () => onAccount(r.userId, name),
                        },
                        {
                          label: "Open the account",
                          href: `/admin/users/${r.userId}`,
                        },
                        {
                          label: copied === r.id ? "Copied" : "Copy",
                          onSelect: () =>
                            void navigator.clipboard.writeText(runText(r, details[r.id])).then(
                              () => setCopied(r.id),
                              () => setCopied(null),
                            ),
                        },
                      ]}
                    />
                  </span>
                </div>
                {open ? <RunDetails run={r} id={detailsId} onDetail={remember} /> : null}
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
