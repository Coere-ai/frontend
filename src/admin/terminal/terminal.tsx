"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { ACTIONS, getJson } from "../tools/server";

import "./terminal.css";

import { pressTab } from "./complete";
import { CANCELLED, Confirmer, QUESTION } from "./confirm";
import { choiceColumns, runLine, type Io, type Tone } from "./run";

/**
 * The admin terminal (docs/admin.md): a dark full screen dialog that reads
 * like a shell. A prompt, a blinking caret, scrollback, history on the
 * arrow keys, Tab completion, Ctrl+L to clear, Ctrl+C to drop the line or
 * stop a command, Esc to close. What each command does is in run.ts.
 *
 * The scrollback and history live for the page's session, so closing and
 * opening again, or moving between admin pages, keeps them. Nothing is
 * stored in the browser.
 */

interface Entry {
  id: number;
  text: string;
  tone: Tone | "input";
  /** For a line typed: the prompt it was typed at, drawn in its colours. */
  at?: "shell" | "question";
  /** The question it answered, when it is not the y/N one. */
  q?: string;
}

const PROMPT_USER = "admin@coere";
const MAX_LINES = 2000;
const MAX_HISTORY = 200;
const WELCOME = "Coere admin terminal. Type ls for the commands and help <command> for one.\nTab completes, the arrow keys walk the history, Esc closes.";

// The page session's scrollback and history.
const session = { entries: [{ id: 0, text: WELCOME, tone: "muted" as const }] as Entry[], history: [] as string[], seq: 1 };

/** The question's colour: the panel's amber series hue, so a pending change stands out. */
const ASK = "var(--color-series-4)";

const TONE_COLOR: Record<Entry["tone"], string> = {
  out: "var(--color-ink)",
  table: "var(--color-ink)",
  input: "var(--color-ink)",
  muted: "var(--color-muted)",
  error: "#ff6369",
  ok: "var(--color-positive)",
};

function Prompt() {
  return (
    <span aria-hidden="true">
      <span style={{ color: "var(--color-positive)" }}>{PROMPT_USER}</span>
      <span style={{ color: "var(--color-muted)" }}>:</span>
      <span style={{ color: "var(--color-chart)" }}>~</span>
      <span style={{ color: "var(--color-muted)" }}>$</span>
    </span>
  );
}

export function Terminal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [entries, setEntries] = useState<Entry[]>(() => session.entries);
  const [value, setValue] = useState("");
  const [cursor, setCursor] = useState(0);
  const [busy, setBusy] = useState(false);
  // The question waiting for its answer: the y/N one, or a typed confirm such as a username.
  const [question, setQuestion] = useState<string | null>(null);
  const asking = question !== null;
  const [focused, setFocused] = useState(true);
  const [width, setWidth] = useState(80);

  const input = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLSpanElement>(null);
  const confirmer = useRef(new Confirmer());
  const lastWasTab = useRef(false);
  const historyAt = useRef<number | null>(null);
  const draft = useRef("");
  const runId = useRef(0);
  const wantCursor = useRef<number | null>(null);

  const push = useCallback((text: string, tone: Entry["tone"], at?: Entry["at"], q?: string) => {
    setEntries((prev) => {
      const next = [...prev, { id: session.seq++, text, tone, at, ...(q && q !== QUESTION ? { q } : {}) }].slice(-MAX_LINES);
      session.entries = next;
      return next;
    });
  }, []);

  const clearScreen = useCallback(() => {
    session.entries = [];
    setEntries([]);
  }, []);

  // The caret follows what is typed; after a completion or a history step it goes where asked.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el || wantCursor.current === null) return;
    el.setSelectionRange(wantCursor.current, wantCursor.current);
    wantCursor.current = null;
  });

  // The newest line stays in view.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries, asking, busy]);

  // How many characters fit on a line, for the double Tab's columns.
  useEffect(() => {
    const el = scroller.current;
    const m = measure.current;
    if (!el || !m) return;
    const read = () => {
      const ch = m.getBoundingClientRect().width / 10 || 8;
      setWidth(Math.max(20, Math.floor((el.clientWidth - 32) / ch)));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    input.current?.focus();
    const c = confirmer.current;
    return () => c.cancel();
  }, []);

  const setLine = (line: string, at = line.length) => {
    setValue(line);
    setCursor(at);
    wantCursor.current = at;
  };

  const run = async (line: string) => {
    const id = ++runId.current;
    const live = () => runId.current === id;
    const io: Io = {
      get: (path) => getJson(path),
      actions: ACTIONS,
      confirm: async (lines) => {
        if (!live()) return false;
        for (const l of lines) push(l, "out");
        setQuestion(QUESTION);
        const yes = await confirmer.current.ask();
        setQuestion(null);
        if (!yes && live()) push(CANCELLED, "muted");
        return yes && live();
      },
      ask: async (lines, q) => {
        if (!live()) return null;
        for (const l of lines) push(l, "out");
        setQuestion(q);
        const typed = await confirmer.current.askText();
        setQuestion(null);
        if (typed === null && live()) push(CANCELLED, "muted");
        return live() ? typed : null;
      },
      print: (text, tone = "out") => {
        if (live()) push(text, tone);
      },
      clear: clearScreen,
      close: onClose,
      open: (href) => {
        onClose();
        router.push(href);
      },
      width,
      download: async (path) => {
        let res: Response;
        try {
          res = await fetch(path, { cache: "no-store", credentials: "same-origin" });
        } catch {
          throw new Error("Could not reach the server. Check the connection and try again.");
        }
        if (res.status === 404) throw new Error("Not found. If the session ended, reload the page to sign in again.");
        if (!res.ok) throw new Error(`The server answered ${res.status}. Try again in a minute.`);
        const blob = await res.blob();
        const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "coere-metrics";
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        return { name, bytes: blob.size };
      },
    };
    setBusy(true);
    try {
      await runLine(io, line);
    } finally {
      if (live()) setBusy(false);
      input.current?.focus();
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const at = el.selectionStart ?? value.length;
    const isTab = e.key === "Tab";
    if (!isTab) lastWasTab.current = false;

    if (e.key === "Escape") {
      e.preventDefault();
      confirmer.current.cancel();
      onClose();
      return;
    }
    if (e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "c" || e.key === "C")) {
      // With text picked in the input, Ctrl+C copies as usual.
      if (el.selectionStart !== el.selectionEnd) return;
      e.preventDefault();
      push(`${value}^C`, "input", asking ? "question" : "shell", question ?? undefined);
      if (asking) confirmer.current.cancel();
      else if (busy) {
        runId.current++;
        setBusy(false);
        push("Stopped. A change the server already started may still finish.", "muted");
      }
      setLine("");
      historyAt.current = null;
      return;
    }
    if (e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "l" || e.key === "L")) {
      e.preventDefault();
      clearScreen();
      return;
    }
    if (e.ctrlKey && !e.metaKey && (e.key === "u" || e.key === "U")) {
      e.preventDefault();
      setLine(value.slice(at), 0);
      return;
    }
    if (isTab) {
      e.preventDefault();
      if (asking || busy || e.shiftKey) return;
      const r = pressTab(value, at, lastWasTab.current);
      lastWasTab.current = true;
      if (r.list) {
        push(value, "input", "shell");
        push(choiceColumns(r.list, width), "table");
      }
      if (r.line !== value || r.cursor !== at) setLine(r.line, r.cursor);
      return;
    }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      if (asking) return;
      e.preventDefault();
      const h = session.history;
      if (!h.length) return;
      if (historyAt.current === null) {
        if (e.key === "ArrowDown") return;
        draft.current = value;
        historyAt.current = h.length - 1;
      } else {
        historyAt.current += e.key === "ArrowUp" ? -1 : 1;
      }
      if (historyAt.current < 0) historyAt.current = 0;
      if (historyAt.current >= h.length) {
        historyAt.current = null;
        setLine(draft.current);
        return;
      }
      setLine(h[historyAt.current]);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (asking) {
        push(value, "input", "question", question ?? undefined);
        setLine("");
        confirmer.current.answer(value);
        return;
      }
      if (busy) return;
      const line = value;
      push(line, "input", "shell");
      setLine("");
      historyAt.current = null;
      if (line.trim()) {
        const h = session.history;
        if (h.at(-1) !== line) h.push(line);
        if (h.length > MAX_HISTORY) h.splice(0, h.length - MAX_HISTORY);
        void run(line);
      }
    }
  };

  const before = value.slice(0, cursor);
  const under = value.slice(cursor, cursor + 1);
  const after = value.slice(cursor + 1);
  const label = question;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-stretch justify-center lg:items-center lg:p-[4vh]"
      style={{ background: "rgba(0, 0, 0, 0.62)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-terminal-title"
        aria-describedby="admin-terminal-help"
        className="admin-terminal flex h-dvh w-full flex-col overflow-hidden lg:h-[86vh] lg:max-w-[1180px] lg:rounded-xl lg:border"
        style={{ background: "#0a0a0b", borderColor: "var(--color-border)", fontFamily: "var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" }}
        onKeyDown={(e) => {
          // Focus never leaves the dialog: Tab from anything but the line goes back to it.
          if (e.key === "Tab" && e.target !== input.current) {
            e.preventDefault();
            input.current?.focus();
          }
          if (e.key === "Escape" && e.target !== input.current) {
            e.preventDefault();
            onClose();
          }
        }}
      >
        <div className="flex h-10 shrink-0 items-center justify-between border-b px-4 text-[12px]" style={{ borderColor: "var(--color-border)", background: "#111113" }}>
          <h2 id="admin-terminal-title" className="font-normal text-[color:var(--color-muted)]">
            {PROMPT_USER}: ~ terminal
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-[12px] text-[color:var(--color-muted)] transition-colors hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)]"
          >
            Close <span className="text-[color:var(--color-muted-soft)]">Esc</span>
          </button>
        </div>
        <p id="admin-terminal-help" className="sr-only">
          Type a command and press Enter. ls lists the commands. Tab completes. Escape closes.
        </p>

        <div
          ref={scroller}
          className="min-h-0 flex-1 overflow-auto px-4 py-3 text-[12px] leading-[1.55] sm:text-[13px]"
          onMouseUp={() => {
            // A click puts the caret back on the line, unless it picked text to copy.
            if (window.getSelection()?.isCollapsed !== false) input.current?.focus();
          }}
        >
          <span ref={measure} aria-hidden="true" className="invisible absolute whitespace-pre">
            0000000000
          </span>
          <div role="log" aria-live="polite" aria-relevant="additions" aria-label="Terminal output">
            {entries.map((e) => (
              <pre
                key={e.id}
                // Tables keep their lines and scroll sideways; everything else wraps at the edge, as a terminal does.
                className={`m-0 font-[inherit] ${e.tone === "table" ? "whitespace-pre" : "whitespace-pre-wrap [overflow-wrap:anywhere]"}`}
                style={{ color: TONE_COLOR[e.tone] }}
              >
                {e.at === "shell" ? (
                  <>
                    <Prompt />{" "}
                  </>
                ) : e.at === "question" ? (
                  <span style={{ color: ASK }}>{e.q ?? QUESTION} </span>
                ) : null}
                {e.text || (e.at ? "" : " ")}
              </pre>
            ))}
          </div>

          <div className="relative flex min-w-0 flex-wrap items-baseline gap-x-[1ch]">
            {busy && !asking ? (
              <span className="terminal-wait text-[color:var(--color-muted)]" aria-hidden="true">
                Working
              </span>
            ) : (
              <>
                {label ? <span style={{ color: ASK }}>{label}</span> : <Prompt />}
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-all" style={{ color: "var(--color-ink)" }} aria-hidden="true">
                  {before}
                  <span className={`terminal-caret ${focused ? "is-on" : ""}`}>{under || " "}</span>
                  {after}
                </span>
              </>
            )}
            <input
              ref={input}
              value={value}
              aria-label={label ? (label === QUESTION ? `${QUESTION} Type y to go ahead.` : label) : "Command"}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="send"
              onChange={(e) => {
                setValue(e.target.value);
                setCursor(e.target.selectionStart ?? e.target.value.length);
                historyAt.current = null;
              }}
              onSelect={(e) => setCursor(e.currentTarget.selectionStart ?? value.length)}
              onKeyDown={onKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              className="absolute inset-0 h-full w-full cursor-text border-0 bg-transparent p-0 text-[16px] opacity-0 outline-none"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
