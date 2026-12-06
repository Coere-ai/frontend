"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { Select } from "@/components/ui/select";
import type { AdminResult } from "@/lib/admin/action";
import { accountName, type DeletionPreview } from "@/lib/admin/account-deletion";
import type { LookupAccount, LookupBlock, LookupPayload } from "@/lib/admin/lookup";
import { ago, day } from "@/lib/dashboard/format";
import { Avatar } from "@/site/ui/avatar";

import { BLOCK_FOR, BLOCK_FOR_FORM } from "../terminal/commands";
import { devicesStop } from "../terminal/run";

import { trapTab } from "./focus";
import { ACTIONS, getJson } from "./server";

import "./quick-security.css";

/**
 * The quick security panel (docs/admin.md): a command palette. Type an
 * email, a name, a username, an account id or an IP address; arrows move
 * through the results and Enter opens what can be done: block or unblock
 * the account, block its last known address or network, lift a block, or
 * open its panel, or delete it. Every change asks first, here in the panel,
 * with Cancel focused; a delete first shows what goes. The changes
 * go through the Users and Security pages' own server actions.
 */

type Row = { kind: "address"; address: NonNullable<LookupPayload["address"]> } | { kind: "account"; account: LookupAccount };

type Act =
  | { id: string; label: string; kind: "status"; account: LookupAccount; status: "active" | "suspended" }
  | { id: string; label: string; kind: "block"; target: string; what: "address" | "network" }
  | { id: string; label: string; kind: "lift"; block: LookupBlock }
  | { id: string; label: string; kind: "open"; href: string }
  | { id: string; label: string; kind: "delete"; account: LookupAccount };

const PANEL_REASON = "Blocked from the quick security panel";

const LENGTH_LABEL: Record<(typeof BLOCK_FOR)[number], string> = { "1h": "1 hour", "1d": "1 day", "7d": "7 days", "30d": "30 days", forever: "Until lifted" };
const LENGTHS = BLOCK_FOR.map((l) => ({ value: l, label: LENGTH_LABEL[l] }));

const rowKey = (r: Row) => (r.kind === "address" ? "address" : r.account.id);

function actionsFor(row: Row): Act[] {
  if (row.kind === "address") {
    const a = row.address;
    return [
      { id: "ip", label: `Block the address ${a.ip}`, kind: "block", target: a.ip, what: "address" },
      { id: "net", label: `Block the network ${a.network}`, kind: "block", target: a.network, what: "network" },
      ...a.blocks.map((b): Act => ({ id: `lift-${b.id}`, label: `Lift the block on ${b.target}`, kind: "lift", block: b })),
    ];
  }
  const u = row.account;
  const out: Act[] = [
    u.status === "suspended"
      ? { id: "restore", label: "Unblock the account", kind: "status", account: u, status: "active" }
      : { id: "suspend", label: "Block the account", kind: "status", account: u, status: "suspended" },
  ];
  if (u.lastIp) {
    const net = u.lastNetwork;
    out.push({ id: "ip", label: `Block the last address ${u.lastIp}`, kind: "block", target: u.lastIp, what: "address" });
    if (net) out.push({ id: "net", label: `Block its network ${net}`, kind: "block", target: net, what: "network" });
    for (const b of u.ipBlocks) out.push({ id: `lift-${b.id}`, label: `Lift the block on ${b.target}`, kind: "lift", block: b });
  }
  out.push({ id: "open", label: "Open the account's panel", kind: "open", href: `/admin/users/${u.id}` });
  out.push({ id: "delete", label: "Delete the account", kind: "delete", account: u });
  return out;
}

const name = (u: LookupAccount) => u.username ?? u.displayName ?? "No username";

function confirmText(a: Act, length: (typeof BLOCK_FOR)[number]): string {
  if (a.kind === "status") {
    return a.status === "suspended"
      ? `Block ${name(a.account)}? The account is suspended. ${devicesStop(a.account.devices)}`
      : `Unblock ${name(a.account)}? The account is restored and its devices work again.`;
  }
  if (a.kind === "block") return `Block the ${a.what} ${a.target} from the whole site, ${LENGTH_LABEL[length].toLowerCase()}? Every request from it gets a 403 within about 30 seconds.`;
  if (a.kind === "lift") return `Lift the ${a.block.source === "auto" ? "automatic" : "manual"} block on ${a.block.target}? Requests from it are let through again within about 30 seconds.`;
  return "";
}

function Meta({ children }: { children: React.ReactNode }) {
  return <span className="whitespace-nowrap">{children}</span>;
}

export function QuickSecurity({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<LookupPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [actAt, setActAt] = useState(0);
  const [asking, setAsking] = useState<Act | null>(null);
  const [length, setLength] = useState<(typeof BLOCK_FOR)[number]>("1d");
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [reload, setReload] = useState(0);
  const [deletion, setDeletion] = useState<DeletionPreview | null>(null);

  const dialog = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const actList = useRef<HTMLUListElement>(null);
  const cancelBtn = useRef<HTMLButtonElement>(null);

  const rows: Row[] = useMemo(() => {
    if (!found) return [];
    return [...(found.address ? [{ kind: "address" as const, address: found.address }] : []), ...found.accounts.map((account) => ({ kind: "account" as const, account }))];
  }, [found]);
  // The picked row is found again in each answer, so after a change it shows what the server now holds.
  const picked = pickedKey === null ? null : (rows.find((r) => rowKey(r) === pickedKey) ?? null);
  const acts = useMemo(() => (picked ? actionsFor(picked) : []), [picked]);

  // Search as the person types, a quarter second after the last key.
  useEffect(() => {
    const q = typed.trim();
    const ctl = new AbortController();
    const t = setTimeout(
      async () => {
        if (!q) {
          setFound(null);
          setError(null);
          return;
        }
        setLoading(true);
        try {
          const r = await getJson<LookupPayload>(`/api/admin/lookup?q=${encodeURIComponent(q)}`, ctl.signal);
          setFound(r);
          setError(null);
          setActive(0);
        } catch (err) {
          if (!(err instanceof DOMException && err.name === "AbortError")) setError(err instanceof Error ? err.message : "The search did not work.");
        } finally {
          if (!ctl.signal.aborted) setLoading(false);
        }
      },
      q ? 220 : 0,
    );
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [typed, reload]);

  useEffect(() => {
    if (asking) cancelBtn.current?.focus();
    else if (picked) actList.current?.focus();
    else search.current?.focus();
  }, [asking, picked]);

  const choose = async (a: Act) => {
    if (a.kind === "open") {
      onClose();
      router.push(a.href);
      return;
    }
    setNotice(null);
    if (a.kind === "delete") {
      setWorking(true);
      try {
        setDeletion(await getJson<DeletionPreview>(`/api/admin/users/${encodeURIComponent(a.account.id)}/deletion`));
        setAsking(a);
      } catch (err) {
        setNotice({ ok: false, text: err instanceof Error ? err.message : "Could not read the account." });
      } finally {
        setWorking(false);
      }
      return;
    }
    setAsking(a);
  };

  const deleteReady = asking?.kind === "delete" && deletion !== null && !deletion.refusal;

  const go = async () => {
    const a = asking;
    if (!a || working) return;
    setWorking(true);
    let r: AdminResult;
    if (a.kind === "delete") {
      if (!deleteReady || !deletion) return;
      setWorking(true);
      r = await ACTIONS.deleteAccount({ userId: deletion.id, confirm: true });
      setWorking(false);
      setAsking(null);
      setDeletion(null);
      setNotice(r.ok ? { ok: true, text: r.notice } : { ok: false, text: r.error });
      if (r.ok) setPickedKey(null);
      setReload((n) => n + 1);
      return;
    }
    if (a.kind === "status") r = await ACTIONS.setStatus(a.account.id, a.status);
    else if (a.kind === "lift") r = await ACTIONS.unblockAddress(a.block.id);
    else if (a.kind === "block") {
      const f = new FormData();
      f.set("target", a.target);
      f.set("for", BLOCK_FOR_FORM[length]);
      f.set("reason", PANEL_REASON);
      r = await ACTIONS.blockAddress(f);
    } else r = { ok: false, error: "Pick an action." };
    setWorking(false);
    setAsking(null);
    setNotice(r.ok ? { ok: true, text: r.notice } : { ok: false, text: r.error });
    setReload((n) => n + 1);
  };

  const onDialogKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "Tab" && dialog.current) {
      trapTab(e, dialog.current);
      return;
    }
    // y and n answer the question, except while a field takes the letters (the length dropdown's type ahead).
    if (asking && !(e.target instanceof HTMLElement && (e.target.getAttribute("role") === "combobox" || e.target instanceof HTMLInputElement))) {
      if (e.key === "y" || e.key === "Y") {
        e.preventDefault();
        void go();
      } else if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        setAsking(null);
      }
      return;
    }
    if (picked && e.target === actList.current) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setActAt((i) => (i + (e.key === "ArrowDown" ? 1 : acts.length - 1)) % Math.max(1, acts.length));
      } else if (e.key === "Enter" && acts[actAt]) {
        e.preventDefault();
        void choose(acts[actAt]);
      } else if (e.key === "Backspace" || e.key === "ArrowLeft") {
        e.preventDefault();
        setPickedKey(null);
        setNotice(null);
      }
    }
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!rows.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const r = rows[active];
      if (r) {
        setPickedKey(rowKey(r));
        setActAt(0);
        setNotice(null);
      }
    }
  };

  const optionId = (i: number) => `qs-option-${i}`;
  const title = picked ? (picked.kind === "address" ? picked.address.ip : name(picked.account)) : null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center px-4 pt-[10vh] sm:pt-[14vh]"
      style={{ background: "rgba(0, 0, 0, 0.55)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="qs-title"
        onKeyDown={onDialogKey}
        className="quick-security flex max-h-[76vh] w-full max-w-[660px] flex-col overflow-hidden rounded-2xl border"
        style={{ background: "var(--color-surface)", borderColor: "var(--color-border)", boxShadow: "0 24px 64px rgba(0,0,0,0.5)" }}
      >
        <div className="flex items-center justify-between gap-3 border-b px-5 py-4" style={{ borderColor: "var(--color-border)" }}>
          <h2 id="qs-title" className="flex items-center gap-2 text-[16px] font-semibold text-[color:var(--color-ink)]">
            <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
            </svg>
            Security
          </h2>
          <button type="button" onClick={onClose} className="rounded-lg px-2.5 py-1 text-[12.5px] font-medium text-[color:var(--color-ink)] transition-colors hover:bg-[color:var(--color-raised)]">
            Close
          </button>
        </div>
        <div className="space-y-2 px-5 pt-4 pb-2">
          <p className="text-[11px] font-semibold tracking-widest text-[color:var(--color-ink)] uppercase">Find an account or address</p>
          <div className="flex items-center gap-2 rounded-lg border px-3" style={{ borderColor: "var(--color-border)", background: "var(--color-raised)" }}>
          <input
            ref={search}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setPickedKey(null);
              setAsking(null);
              setNotice(null);
            }}
            onKeyDown={onSearchKey}
            placeholder="Email, name, username, id or IP address"
            role="combobox"
            aria-expanded={rows.length > 0 && !picked}
            aria-controls="qs-results"
            aria-activedescendant={rows.length && !picked ? optionId(active) : undefined}
            aria-autocomplete="list"
            aria-label="Search accounts or an address"
            autoComplete="off"
            spellCheck={false}
            className="h-10 min-w-0 flex-1 bg-transparent text-[14px] text-[color:var(--color-ink)] outline-none placeholder:text-[color:var(--color-muted-soft)]"
          />
          <kbd className="hidden shrink-0 rounded border px-1.5 text-[11px] text-[color:var(--color-muted-soft)] sm:inline" style={{ borderColor: "var(--color-border)" }}>
            Esc
          </kbd>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {picked ? (
            <div className="px-5 py-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="truncate text-[13px] text-[color:var(--color-ink)]">{title}</p>
                <button
                  type="button"
                  onClick={() => {
                    setPickedKey(null);
                    setNotice(null);
                  }}
                  className="shrink-0 rounded-md px-2 py-1 text-[12px] text-[color:var(--color-muted)] hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)]"
                >
                  Back to results
                </button>
              </div>
              {asking ? (
                <div className="rounded-xl border p-4" style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)" }}>
                  {asking.kind === "delete" && deletion ? (
                    <>
                      <p className="text-[14px] font-medium text-[color:var(--color-ink)]">Delete {accountName(deletion)}?</p>
                      <ul className="mt-2 space-y-1 text-[13px] leading-[1.5] text-[color:var(--color-muted)]">
                        {deletion.lines.map((l) => (
                          <li key={l}>{l}</li>
                        ))}
                        <li className="text-[color:var(--color-ink)]">This cannot be undone.</li>
                      </ul>
                      {deletion.refusal ? (
                        <p className="mt-3 text-[13px]" style={{ color: "var(--color-negative)" }}>
                          {deletion.refusal}
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <p className="text-[14px] leading-[1.5] text-[color:var(--color-ink)]">{confirmText(asking, length)}</p>
                  )}
                  {asking.kind === "block" ? (
                    <div className="mt-3 flex items-center gap-2 text-[12px] text-[color:var(--color-muted)]">
                      <span id="qs-block-for">For</span>
                      <Select
                        tone="panel"
                        size="sm"
                        className="w-auto min-w-[8.5rem]"
                        aria-labelledby="qs-block-for"
                        value={length}
                        onChange={(v) => setLength(v as (typeof BLOCK_FOR)[number])}
                        options={LENGTHS}
                      />
                    </div>
                  ) : null}
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      ref={cancelBtn}
                      type="button"
                      onClick={() => setAsking(null)}
                      className="rounded-lg border px-3 py-1.5 text-[13px] text-[color:var(--color-ink)] hover:bg-[color:var(--color-raised)]"
                      style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}
                    >
                      Cancel <span className="text-[color:var(--color-muted-soft)]">n</span>
                    </button>
                    <button
                      type="button"
                      disabled={working || (asking.kind === "delete" && !deleteReady)}
                      onClick={() => void go()}
                      className="rounded-lg border px-3 py-1.5 text-[13px] font-medium hover:opacity-90 disabled:opacity-50"
                      style={{ background: "var(--color-accent)", borderColor: "var(--color-accent)", color: "var(--color-on-ink)" }}
                    >
                      {working
                        ? "Working"
                        : asking.kind === "delete"
                          ? "Delete account"
                          : asking.kind === "lift"
                            ? "Lift the block"
                            : asking.kind === "status" && asking.status === "active"
                              ? "Unblock"
                              : "Block"}
                      <span className="opacity-60"> y</span>
                    </button>
                  </div>
                </div>
              ) : (
                <ul ref={actList} role="listbox" tabIndex={0} aria-label={`What to do with ${title}`} aria-activedescendant={`qs-act-${actAt}`} className="overflow-hidden rounded-xl border outline-none" style={{ borderColor: "var(--color-border)" }}>
                  {acts.map((a, i) => (
                    <li
                      key={a.id}
                      id={`qs-act-${i}`}
                      role="option"
                      aria-selected={i === actAt}
                      onMouseEnter={() => setActAt(i)}
                      onClick={() => void choose(a)}
                      className={`flex h-10 cursor-pointer items-center px-3.5 text-[13px] ${i ? "border-t" : ""}`}
                      style={{ borderColor: "var(--color-rule-subtle)", ...(i === actAt ? { background: "var(--color-raised)", color: "var(--color-ink)" } : { color: "var(--color-ink)" }) }}
                    >
                      {a.label}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <ul id="qs-results" role="listbox" aria-label="Results" className={`mx-5 my-3 overflow-hidden rounded-xl ${rows.length ? "border" : ""}`} style={{ borderColor: "var(--color-border)" }}>
              {rows.map((r, i) => (
                <li
                  key={rowKey(r)}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => {
                    setPickedKey(rowKey(r));
                    setActAt(0);
                    setNotice(null);
                  }}
                  className={`cursor-pointer px-3.5 py-2.5 ${i ? "border-t" : ""}`}
                  style={{ borderColor: "var(--color-rule-subtle)", background: i === active ? "var(--color-raised)" : undefined }}
                >
                  {r.kind === "address" ? (
                    <>
                      <p className="text-[14px] text-[color:var(--color-ink)]" style={{ fontFamily: "var(--font-geist-mono), monospace" }}>
                        {r.address.ip}
                      </p>
                      <p className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] text-[color:var(--color-muted)]">
                        <Meta>IP address</Meta>
                        <Meta>{r.address.events} events in 30 days</Meta>
                        <Meta>
                          <span style={{ color: r.address.blocks.length ? "var(--color-negative)" : undefined }}>{r.address.blocks.length ? `Blocked by ${r.address.blocks.map((b) => b.target).join(", ")}` : "Not blocked"}</span>
                        </Meta>
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="flex flex-wrap items-baseline gap-x-3 text-[14px] text-[color:var(--color-ink)]">
                        <span className="inline-flex items-center gap-2.5 self-center text-[13.5px] font-medium">
                          <Avatar src={r.account.avatarUrl} name={name(r.account)} size={26} tone="admin" />
                          {name(r.account)}
                        </span>
                        {r.account.email ? <span className="text-[12px] text-[color:var(--color-muted)]">{r.account.email}</span> : null}
                      </p>
                      <p className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] text-[color:var(--color-muted)]">
                        <Meta>{r.account.plan}</Meta>
                        <Meta>Joined {day(r.account.createdAt)}</Meta>
                        <Meta>Seen {r.account.lastSeenAt ? ago(r.account.lastSeenAt) : "never"}</Meta>
                        <Meta>
                          {r.account.devices} {r.account.devices === 1 ? "device" : "devices"}
                        </Meta>
                        <Meta>
                          <span style={{ color: r.account.status === "suspended" ? "var(--color-negative)" : undefined }}>{r.account.status === "suspended" ? "Blocked" : "Active"}</span>
                        </Meta>
                        {r.account.lastIp ? (
                          <Meta>
                            <span style={{ fontFamily: "var(--font-geist-mono), monospace", color: r.account.ipBlocks.length ? "var(--color-negative)" : undefined }}>
                              {r.account.lastIp}
                              {r.account.ipBlocks.length ? " blocked" : ""}
                            </span>
                          </Meta>
                        ) : null}
                      </p>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t px-4 py-2 text-[12px] text-[color:var(--color-muted-soft)]" style={{ borderColor: "var(--color-border)" }}>
          <p role="status" aria-live="polite" style={{ color: notice ? (notice.ok ? "var(--color-positive)" : "#ff6369") : error ? "#ff6369" : undefined }}>
            {notice?.text ?? error ?? (loading ? "Searching" : typed.trim() && found && !rows.length ? "Nothing matches." : found ? `${found.accounts.length} ${found.accounts.length === 1 ? "account" : "accounts"}` : "")}
          </p>
          <p className="hidden sm:block">Arrows move, Enter opens, Esc closes</p>
        </div>
      </div>
    </div>
  );
}
