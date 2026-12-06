"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import type { LookupAccount, LookupPayload } from "@/lib/admin/lookup";
import { Avatar } from "@/site/ui/avatar";

import { jumpTo } from "../metrics/jump";
import { useLiveValue } from "../metrics/readers";
import { hrefFor, pageLabel, type EntryKind, type EntryTool, type RegistryEntry } from "../metrics/registry";
import { groupByPage, searchRegistry, suggestions } from "../metrics/search";

import { trapTab } from "./focus";
import { getJson } from "./server";

/**
 * Spotlight (Cmd+I on a Mac, Ctrl+I elsewhere, or /): one large field that
 * searches every page, section, tile, chart, table, setting and tool of the
 * panel on each keystroke, from the local registry, grouped by page. Each
 * row says what the thing is called, what kind of thing it is, the page it
 * is on, and its live figure when it has one. Accounts are searched too,
 * through the lookup route, after a short pause in typing. Up and Down
 * move, Enter goes, Esc closes.
 */

const KIND_WORD: Record<EntryKind, string> = { page: "Page", section: "Section", tile: "Figure", chart: "Chart", table: "Table", action: "Action", setting: "Setting" };

type Row = { type: "entry"; entry: RegistryEntry; group: string } | { type: "account"; account: LookupAccount; group: string };

const LOOKUP_PAUSE_MS = 250;

function useAccountSearch(query: string): LookupAccount[] {
  const [found, setFound] = useState<{ q: string; accounts: LookupAccount[] }>({ q: "", accounts: [] });
  const q = query.trim();
  useEffect(() => {
    if (q.length < 2) return;
    const ctl = new AbortController();
    const timer = window.setTimeout(() => {
      getJson<LookupPayload>(`/api/admin/lookup?q=${encodeURIComponent(q)}`, ctl.signal)
        .then((p) => setFound({ q, accounts: p.accounts.slice(0, 5) }))
        .catch(() => undefined);
    }, LOOKUP_PAUSE_MS);
    return () => {
      ctl.abort();
      window.clearTimeout(timer);
    };
  }, [q]);
  return q.length >= 2 && found.q === q ? found.accounts : [];
}

/** Whether the query reads as a person or an address more than a figure. */
const looksLikePerson = (q: string) => /@|^\d{1,3}(\.\d{1,3}){1,3}$|:|^[0-9a-f]{8}-/i.test(q.trim());

function LiveValue({ entry }: { entry: RegistryEntry }) {
  const text = useLiveValue(entry.value);
  if (!entry.value) return null;
  return (
    <span className="shrink-0 font-mono text-[13px] tabular-nums text-[color:var(--color-ink)]" aria-label={text ? `Now ${text}` : undefined}>
      {text ?? <span className="text-[color:var(--color-muted-soft)]">…</span>}
    </span>
  );
}

function rowWhere(entry: RegistryEntry): string {
  if (entry.tool) return "Anywhere";
  return entry.kind === "page" ? entry.path : pageLabel(entry.page);
}

export function Spotlight({ onClose, onTool }: { onClose: (opts?: { keepFocus?: boolean }) => void; onTool: (tool: EntryTool) => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const [typed, setTyped] = useState("");
  const [active, setActive] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const accounts = useAccountSearch(typed);

  useEffect(() => field.current?.focus(), []);

  const groups = useMemo(() => {
    const q = typed.trim();
    if (!q) {
      const base = suggestions();
      return [
        { label: "Pages", rows: base.filter((e) => e.kind === "page").map((entry): Row => ({ type: "entry", entry, group: "Pages" })) },
        { label: "Tools and actions", rows: base.filter((e) => e.kind === "action").map((entry): Row => ({ type: "entry", entry, group: "Tools and actions" })) },
      ];
    }
    // The page the admin is on comes first; the rest keep the order of their best match.
    const ordered = groupByPage(searchRegistry(q, 40)).sort((a, b) => Number(b.hits[0]?.entry.path === pathname && b.page !== "tools") - Number(a.hits[0]?.entry.path === pathname && a.page !== "tools"));
    const found = ordered.map((g) => ({ label: g.label, rows: g.hits.map((h): Row => ({ type: "entry", entry: h.entry, group: g.label })) }));
    const people = accounts.length ? [{ label: "Accounts", rows: accounts.map((account): Row => ({ type: "account", account, group: "Accounts" })) }] : [];
    return looksLikePerson(q) ? [...people, ...found] : [...found, ...people];
  }, [typed, accounts, pathname]);

  const rows = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  const at = Math.min(active, Math.max(0, rows.length - 1));

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`#sl-option-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [at, rows.length]);

  const go = (row: Row | undefined) => {
    if (!row) return;
    if (row.type === "account") {
      onClose({ keepFocus: true });
      jumpTo(`/admin/users/${row.account.id}`, router);
      return;
    }
    const e = row.entry;
    if (e.tool) return onTool(e.tool);
    if (e.download) {
      onClose({ keepFocus: true });
      window.location.assign(e.download);
      return;
    }
    onClose({ keepFocus: true });
    jumpTo(hrefFor(e), router);
  };

  const onFieldKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!rows.length) return;
      setActive((at + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(rows[at]);
    } else if (e.key === "Home" && e.ctrlKey) {
      setActive(0);
    }
  };

  let index = -1;
  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center px-4 pt-[12vh] sm:pt-[16vh]"
      style={{ background: "rgba(0, 0, 0, 0.5)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sl-title"
        onKeyDown={(e) => {
          const mod = e.metaKey || e.ctrlKey;
          if (e.key === "Escape" || (mod && !e.altKey && !e.shiftKey && (e.code === "KeyI" || e.key.toLowerCase() === "i"))) {
            e.preventDefault();
            onClose();
          } else if (dialog.current) trapTab(e, dialog.current);
        }}
        className="spotlight flex max-h-[70vh] w-full max-w-[720px] flex-col overflow-hidden rounded-2xl border"
        style={{ background: "var(--color-surface)", borderColor: "var(--color-border)", boxShadow: "0 28px 80px rgba(0,0,0,0.55)" }}
      >
        <h2 id="sl-title" className="sr-only">
          Search the admin panel
        </h2>
        <div className="flex items-center gap-3 px-5">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" className="shrink-0 text-[color:var(--color-muted)]">
            <circle cx="8.5" cy="8.5" r="5.75" stroke="currentColor" strokeWidth="1.5" />
            <path d="M13 13l4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            ref={field}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setActive(0);
            }}
            onKeyDown={onFieldKey}
            placeholder="Search figures, pages, accounts and actions"
            role="combobox"
            aria-expanded={rows.length > 0}
            aria-controls="sl-results"
            aria-activedescendant={rows.length ? `sl-option-${at}` : undefined}
            aria-autocomplete="list"
            aria-label="Search the admin panel"
            autoComplete="off"
            spellCheck={false}
            className="h-16 min-w-0 flex-1 bg-transparent text-[21px] text-[color:var(--color-ink)] outline-none placeholder:text-[color:var(--color-muted-soft)]"
          />
          <kbd className="hidden shrink-0 rounded border px-1.5 text-[11px] text-[color:var(--color-muted-soft)] sm:inline" style={{ borderColor: "var(--color-border)" }}>
            Esc
          </kbd>
        </div>

        <div ref={list} id="sl-results" role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto border-t px-2 pt-1 pb-2" style={{ borderColor: "var(--color-border)" }}>
          {rows.length === 0 ? (
            <p className="px-3 py-6 text-center text-[13px] text-[color:var(--color-muted)]">Nothing matches {typed.trim() ? `"${typed.trim()}"` : ""}. Try another word.</p>
          ) : (
            groups.map((g) =>
              g.rows.length ? (
                <div key={g.label} role="group" aria-label={g.label}>
                  <div className="px-3 pt-3 pb-1 text-[11.5px] font-medium tracking-wide text-[color:var(--color-muted-soft)] uppercase" aria-hidden="true">
                    {g.label}
                  </div>
                  {g.rows.map((row) => {
                    index += 1;
                    const i = index;
                    const on = i === at;
                    const key = row.type === "entry" ? row.entry.id : `acct-${row.account.id}`;
                    return (
                      <div
                        key={key}
                        id={`sl-option-${i}`}
                        role="option"
                        aria-selected={on}
                        onMouseMove={() => active !== i && setActive(i)}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => go(row)}
                        className="flex cursor-pointer items-center gap-4 rounded-lg px-3 py-2.5"
                        style={on ? { background: "var(--color-raised)", boxShadow: "inset 0 0 0 1px var(--color-border)" } : undefined}
                      >
                        {row.type === "entry" ? (
                          <>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[14.5px] text-[color:var(--color-ink)]">{row.entry.label}</div>
                              <div className="mt-0.5 truncate text-[12px] text-[color:var(--color-muted)]">
                                {KIND_WORD[row.entry.kind]} on {rowWhere(row.entry)}
                                {on ? <span className="text-[color:var(--color-muted-soft)]">. {row.entry.definition}</span> : null}
                              </div>
                            </div>
                            <LiveValue entry={row.entry} />
                          </>
                        ) : (
                          <>
                            <Avatar src={row.account.avatarUrl} name={row.account.displayName ?? row.account.username} size={28} tone="admin" />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[14.5px] text-[color:var(--color-ink)]">{row.account.username ?? row.account.displayName ?? "Account"}</div>
                              <div className="mt-0.5 truncate text-[12px] text-[color:var(--color-muted)]">
                                Account on Users. Plan {row.account.plan}, joined {row.account.createdAt.slice(0, 10)}
                                {row.account.status === "suspended" ? ", suspended" : ""}
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : null,
            )
          )}
        </div>
        <div className="flex items-center gap-4 border-t px-5 py-2 text-[11.5px] text-[color:var(--color-muted-soft)]" style={{ borderColor: "var(--color-border)" }} aria-hidden="true">
          <span>Up and Down to move</span>
          <span>Enter to go</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
