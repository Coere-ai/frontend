"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { EmailPreview } from "../email/preview";
import { jumpTo } from "../metrics/jump";
import { ResizeHandle } from "../resize-handle";
import { ASSISTANT_SIZE } from "../sidebar-size";
import { ACTIONS } from "../tools/server";

import { linkLabel, Markdown, PanelLink } from "./markdown";
import { runApproved } from "./run-approved";
import { ask, clearChat, decide, setAssistantOpen, stop, useAssistant, type ViewItem } from "./store";

/**
 * The assistant sidebar (Cmd+U on a Mac, Ctrl+U elsewhere, or a): a panel
 * on the right of every admin page. Answers stream in and are drawn as
 * Markdown with no HTML; a link to a place in the panel is a button that
 * goes there and lights it. A change the assistant asks for is a card with
 * Allow and Deny, and only Allow runs it. The chat lasts while the panel is
 * open in this tab, across pages, and is never stored.
 */

const STARTERS = ["How many people signed up in the last 30 days?", "Where do I see tokens saved?", "Who spent the most on AI this month?", "Any failed admin sign ins this week?"];

function Steps({ steps, streaming }: { steps: string[]; streaming: boolean }) {
  if (!steps.length) return null;
  const shown = streaming ? steps.slice(-1) : [];
  if (!shown.length) return null;
  return <p className="mb-1.5 text-[12px] text-[color:var(--color-muted)]">{shown[0]}…</p>;
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        });
      }}
      className="rounded-md px-1.5 py-0.5 text-[11.5px] text-[color:var(--color-muted-soft)] transition-colors hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)]"
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function Answer({ item, onGo }: { item: Extract<ViewItem, { kind: "answer" }>; onGo: (href: string) => void }) {
  const extra = item.links.filter((l) => !item.text.includes(`](${l.href})`));
  return (
    <div className="group text-[13.5px] leading-[1.6] text-[color:var(--color-ink-soft,var(--color-ink))]">
      <Steps steps={item.steps} streaming={item.streaming} />
      {item.text ? <Markdown text={item.text} onGo={onGo} /> : item.streaming ? <p className="text-[12px] text-[color:var(--color-muted)]">Thinking…</p> : null}
      {extra.length && !item.streaming ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {extra.map((l) => (
            <PanelLink key={l.href} href={l.href} onGo={onGo}>
              {l.label || linkLabel(l.href)}
            </PanelLink>
          ))}
        </div>
      ) : null}
      {!item.streaming && item.text ? (
        <div className="mt-1 opacity-70 transition-opacity group-hover:opacity-100">
          <CopyButton text={item.text} />
        </div>
      ) : null}
    </div>
  );
}

function ProposalCard({ item, onGo }: { item: Extract<ViewItem, { kind: "proposal" }>; onGo: (href: string) => void }) {
  const { proposal: p, state } = item;
  const waiting = state === "waiting";
  // A word the admin types here (SEND for a large send). It starts empty and
  // only the admin fills it; Allow stays off until it matches.
  const [typed, setTyped] = useState("");
  const wordOk = !p.typeToConfirm || typed.trim() === p.typeToConfirm;
  // The admin's Allow is the confirm; the assistant never presses it. The
  // typed word, not anything in the proposal, is what goes to the action.
  const runIt = (x: typeof p) => runApproved(x.run.kind === "start_email_campaign" ? { ...x, run: { ...x.run, confirm: typed.trim() } } : x, ACTIONS);
  return (
    <section
      aria-label={`Approval: ${p.title}`}
      className="rounded-xl border p-4"
      style={{ borderColor: p.danger && waiting ? "var(--color-negative)" : "var(--color-border)", background: "var(--color-raised)" }}
    >
      <p className="text-[11.5px] text-[color:var(--color-muted)]">{waiting ? "The assistant asks to" : state === "denied" ? "You denied" : state === "running" ? "Working on" : state === "done" ? "Done" : "Not done"}</p>
      <h3 className="mt-0.5 text-[14px] font-medium text-[color:var(--color-ink)]">{p.title}</h3>
      <ul className="mt-2 space-y-1 text-[12.5px] leading-[1.5] text-[color:var(--color-muted)]">
        {p.lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
      {p.preview ? (
        <div className="mt-3">
          {/* The cleaned HTML in the Templates tab's own frame: sandboxed, no scripts, no same origin, under the panel's policy. */}
          <EmailPreview subject={p.preview.subject} preheader={p.preview.preheader} html={p.preview.html} postal={p.preview.postal} height={480} controls={false} />
        </div>
      ) : null}
      {p.href ? (
        <div className="mt-2">
          <PanelLink href={p.href} onGo={onGo}>
            {linkLabel(p.href)}
          </PanelLink>
        </div>
      ) : null}
      {waiting && p.typeToConfirm ? (
        <div className="mt-3">
          <label htmlFor={`confirm-${p.toolUseId}`} className="block text-[12px] text-[color:var(--color-muted)]">
            Type {p.typeToConfirm} to allow this
          </label>
          <input
            id={`confirm-${p.toolUseId}`}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="mt-1 h-8 w-full rounded-lg border px-2 font-mono text-[13px] text-[color:var(--color-ink)]"
            style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}
          />
        </div>
      ) : null}
      {waiting ? (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={!wordOk}
            onClick={() => void decide(p.toolUseId, true, runIt)}
            className="h-8 rounded-lg px-3 text-[13px] font-medium transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            style={p.danger ? { background: "var(--color-negative)", color: "#fff" } : { background: "var(--color-ink)", color: "var(--color-canvas)" }}
          >
            Allow
          </button>
          <button
            type="button"
            onClick={() => void decide(p.toolUseId, false, runIt)}
            className="h-8 rounded-lg border px-3 text-[13px] text-[color:var(--color-ink)] transition-colors hover:bg-[color:var(--color-canvas-soft)]"
            style={{ borderColor: "var(--color-border)" }}
          >
            Deny
          </button>
        </div>
      ) : null}
      {state === "running" ? <p className="mt-3 text-[12.5px] text-[color:var(--color-muted)]">Working…</p> : null}
      {state === "denied" ? <p className="mt-3 text-[12.5px] text-[color:var(--color-muted)]">Nothing changed.</p> : null}
      {state === "done" || state === "failed" ? (
        <p role="status" className="mt-3 text-[12.5px]" style={{ color: state === "done" ? "var(--color-positive)" : "var(--color-negative)" }}>
          {item.notice}
        </p>
      ) : null}
      {item.link ? (
        <div className="mt-2 flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded px-2 py-1 font-mono text-[11.5px] text-[color:var(--color-ink)]" style={{ background: "var(--color-surface)" }}>
            {item.link}
          </code>
          <CopyButton text={item.link} />
        </div>
      ) : null}
    </section>
  );
}

export function AssistantPanel() {
  const router = useRouter();
  const s = useAssistant();
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const waitingCard = s.pending !== null;

  useEffect(() => field.current?.focus(), []);
  // The box grows with what is typed, up to eight lines, then scrolls; it shrinks back once sent.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [typed]);
  const lastLength = useMemo(() => s.view.reduce((n, v) => n + (v.kind === "answer" ? v.text.length + v.links.length : 1), 0), [s.view]);
  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastLength]);

  const go = (href: string) => {
    jumpTo(href, router);
    // On a narrow screen the panel covers the page, so it steps aside to show the spot.
    if (window.innerWidth < 1024) setAssistantOpen(false);
  };
  const send = (text: string) => {
    if (!text.trim() || s.busy || waitingCard) return;
    setTyped("");
    void ask(text);
  };

  return (
    <aside
      aria-label="Admin assistant"
      className="fixed inset-y-0 right-0 z-[90] flex w-full flex-col border-l sm:w-[var(--admin-assistant-w,400px)]"
      style={{ background: "var(--color-sidebar)", borderColor: "var(--color-border)", boxShadow: "-16px 0 48px rgba(0,0,0,0.35)" }}
      onKeyDown={(e) => {
        const mod = e.metaKey || e.ctrlKey;
        if (e.key === "Escape" || (mod && !e.altKey && !e.shiftKey && (e.code === "KeyU" || e.key.toLowerCase() === "u"))) {
          e.preventDefault();
          setAssistantOpen(false);
        }
      }}
    >
      <ResizeHandle size={ASSISTANT_SIZE} edge="left" label="Resize the assistant" className="hidden sm:block" />
      <header className="flex h-14 shrink-0 items-center justify-between border-b px-4" style={{ borderColor: "var(--color-border)" }}>
        <div>
          <h2 className="text-[14px] font-medium text-[color:var(--color-ink)]">Assistant</h2>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={clearChat}
            disabled={s.busy || !s.view.length}
            className="rounded-md px-2 py-1 text-[12px] text-[color:var(--color-muted)] transition-colors hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)] disabled:opacity-40"
          >
            Clear chat
          </button>
          <button
            type="button"
            onClick={() => setAssistantOpen(false)}
            aria-label="Close the assistant"
            className="rounded-md px-2 py-1 text-[12px] text-[color:var(--color-muted)] transition-colors hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)]"
          >
            Close
          </button>
        </div>
      </header>

      <div ref={log} role="log" aria-live="polite" aria-busy={s.busy} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5">
        {!s.view.length ? (
          <div className="space-y-4">
            <p className="text-[13px] leading-[1.6] text-[color:var(--color-muted)]">
              Ask about any figure, where something is, or for a change. Changes wait for your Allow.
            </p>
            <div className="flex flex-col gap-1.5">
              {STARTERS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => send(q)}
                  className="rounded-lg border px-3 py-2 text-left text-[12.5px] text-[color:var(--color-ink)] transition-colors hover:bg-[color:var(--color-canvas-soft)]"
                  style={{ borderColor: "var(--color-border)" }}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {s.view.map((item, i) =>
          item.kind === "user" ? (
            <div key={i} className="flex justify-end">
              <p className="max-w-[85%] rounded-xl px-3 py-2 text-[13.5px] leading-[1.5] whitespace-pre-wrap text-[color:var(--color-ink)]" style={{ background: "var(--color-raised)" }}>
                {item.text}
              </p>
            </div>
          ) : item.kind === "answer" ? (
            <Answer key={i} item={item} onGo={go} />
          ) : item.kind === "proposal" ? (
            <ProposalCard key={item.proposal.toolUseId} item={item} onGo={go} />
          ) : (
            <p key={i} role="alert" className="text-[12.5px] text-[color:var(--color-negative)]">
              {item.text}
            </p>
          ),
        )}
      </div>

      <form
        className="shrink-0 border-t p-3"
        style={{ borderColor: "var(--color-border)" }}
        onSubmit={(e) => {
          e.preventDefault();
          send(typed);
        }}
      >
        <div className="flex items-end gap-2 rounded-xl border py-2 pr-2 pl-3" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
          <textarea
            ref={field}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send(typed);
              }
            }}
            rows={2}
            maxLength={4000}
            aria-label="Ask the assistant"
            placeholder={waitingCard ? "Allow or deny the card above first" : "Ask about the admin panel"}
            disabled={waitingCard}
            className="assistant-field max-h-[calc(8*1.5em)] min-h-[44px] min-w-0 flex-1 resize-none overflow-y-auto border-0 bg-transparent text-[13.5px] leading-[1.5] text-[color:var(--color-ink)] outline-none placeholder:text-[color:var(--color-muted-soft)] disabled:opacity-60"
          />
          {s.busy ? (
            <button type="button" onClick={stop} aria-label="Stop" title="Stop" className="grid size-7 shrink-0 place-items-center rounded-md text-[color:var(--color-muted-soft)] transition-colors hover:text-[color:var(--color-ink)]">
              <svg aria-hidden width="14" height="14" viewBox="0 0 14 14" fill="currentColor">
                <rect x="2.5" y="2.5" width="9" height="9" rx="1.5" />
              </svg>
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Send"
              title="Send"
              disabled={!typed.trim() || waitingCard}
              className="grid size-7 shrink-0 place-items-center rounded-md text-[color:var(--color-ink)] transition-colors disabled:text-[color:var(--color-muted-soft)]"
            >
              <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}
