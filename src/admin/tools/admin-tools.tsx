"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { setAssistantOpen, toggleAssistant, useAssistant } from "../assistant/store";

import { trapTab } from "./focus";
import { comboLabel, isMacPlatform, OPEN_TOOL_EVENT, toolForCombo, toolForKey, type AdminTool } from "./hotkeys";

// Loaded on first use, so no admin page pays for them until a key opens one.
const Terminal = dynamic(() => import("../terminal/terminal").then((m) => m.Terminal), { ssr: false });
const QuickSecurity = dynamic(() => import("./quick-security").then((m) => m.QuickSecurity), { ssr: false });
const Spotlight = dynamic(() => import("./spotlight").then((m) => m.Spotlight), { ssr: false });
const AssistantPanel = dynamic(() => import("../assistant/assistant-panel").then((m) => m.AssistantPanel), { ssr: false });

/** Whether this browser's command key is Cmd. False on the server, so the first paint says Ctrl and a Mac corrects it. */
function useMac(): boolean {
  return useSyncExternalStore(
    () => () => undefined,
    () => isMacPlatform(navigator.platform || navigator.userAgent),
    () => false,
  );
}

export function shortcuts(mac: boolean): readonly { key: string; what: string }[] {
  return [
    { key: `${comboLabel("I", mac)} or /`, what: "Search the panel" },
    { key: `${comboLabel("U", mac)} or a`, what: "Open the assistant" },
    { key: "t", what: "Open the terminal" },
    { key: "s", what: "Quick security: find and block" },
    { key: "?", what: "Show these keys" },
    { key: "Esc", what: "Close" },
  ];
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd
      className="inline-flex min-w-[22px] items-center justify-center rounded border px-1.5 text-[11px] leading-[18px] text-[color:var(--color-muted)]"
      style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)", fontFamily: "var(--font-geist-mono), monospace" }}
    >
      {children}
    </kbd>
  );
}

function KeysList({ onClose }: { onClose: () => void }) {
  const mac = useMac();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus(), []);
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center px-4"
      style={{ background: "rgba(0, 0, 0, 0.5)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="keys-title"
        onKeyDown={(e) => {
          if (e.key === "Escape" || e.key === "?") {
            e.preventDefault();
            onClose();
          } else if (box.current) trapTab(e, box.current);
        }}
        className="w-full max-w-[380px] rounded-xl border p-5"
        style={{ background: "var(--color-surface)", borderColor: "var(--color-border)" }}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="keys-title" className="text-[14px] font-medium text-[color:var(--color-ink)]">
            Keys
          </h2>
          <button ref={close} type="button" onClick={onClose} className="rounded-md px-2 py-1 text-[12px] text-[color:var(--color-muted)] hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)]">
            Close
          </button>
        </div>
        <dl className="space-y-2.5 text-[13px]">
          {shortcuts(mac).map((s) => (
            <div key={s.key} className="flex items-center justify-between gap-4">
              <dt className="text-[color:var(--color-muted)]">{s.what}</dt>
              <dd>
                <Kbd>{s.key}</Kbd>
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-[12px] leading-[1.5] text-[color:var(--color-muted-soft)]">The keys work anywhere in the panel, except while you type in a field.</p>
      </div>
    </div>
  );
}

/**
 * The panel's keyboard tools, mounted once in the admin frame: Cmd+I (Ctrl+I
 * off a Mac) or / opens Spotlight, Cmd+U (Ctrl+U) or a the assistant, t the
 * terminal, s the quick security panel, ? the list of keys. The sidebar's
 * buttons open them by mouse through OPEN_TOOL_EVENT. Focus goes back where
 * it was when a tool closes, unless Spotlight jumped somewhere. The
 * assistant is a sidebar, not a dialog, so it stays open beside the page and
 * across pages.
 */
export function AdminTools() {
  const [open, setOpen] = useState<AdminTool | null>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const assistant = useAssistant();

  useEffect(() => {
    const mac = isMacPlatform(navigator.platform || navigator.userAgent);
    const show = (tool: AdminTool) => {
      if (tool === "assistant") return toggleAssistant();
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen(tool);
    };
    const dialogOpen = () => open !== null || !!document.querySelector('[aria-modal="true"]');
    const onKey = (e: KeyboardEvent) => {
      const tool = toolForKey(e, e.target as Element | null, dialogOpen());
      if (!tool) return;
      e.preventDefault();
      show(tool);
    };
    // Cmd+U is the browser's View Source in some browsers, so the combinations are caught first and cancelled.
    const onCombo = (e: KeyboardEvent) => {
      const tool = toolForCombo(e, e.target as Element | null, dialogOpen(), mac);
      if (!tool) return;
      e.preventDefault();
      e.stopPropagation();
      show(tool);
    };
    const onOpen = (e: Event) => {
      const tool = (e as CustomEvent<AdminTool>).detail;
      if (tool === "assistant") return show(tool);
      if (open === null && (tool === "terminal" || tool === "security" || tool === "keys" || tool === "spotlight")) show(tool);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onCombo, { capture: true });
    window.addEventListener(OPEN_TOOL_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onCombo, { capture: true });
      window.removeEventListener(OPEN_TOOL_EVENT, onOpen);
    };
  }, [open]);

  // The page behind does not scroll while a tool is open.
  useEffect(() => {
    if (!open) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
    };
  }, [open]);

  const close = (opts: { keepFocus?: boolean } = {}) => {
    setOpen(null);
    const el = returnTo.current;
    returnTo.current = null;
    // After the dialog is gone, so the focus lands on the page. A jump moves the focus to its spot itself.
    if (!opts.keepFocus) requestAnimationFrame(() => (el && document.contains(el) ? el.focus() : undefined));
  };

  const dialog =
    open === "terminal" ? (
      <Terminal onClose={close} />
    ) : open === "security" ? (
      <QuickSecurity onClose={close} />
    ) : open === "keys" ? (
      <KeysList onClose={close} />
    ) : open === "spotlight" ? (
      <Spotlight
        onClose={close}
        onTool={(tool) => {
          close({ keepFocus: tool === "assistant" });
          if (tool === "assistant") setAssistantOpen(true);
          else requestAnimationFrame(() => setOpen(tool));
        }}
      />
    ) : null;
  return (
    <>
      {assistant.open ? <AssistantPanel /> : null}
      {dialog}
    </>
  );
}

const openTool = (tool: AdminTool) => window.dispatchEvent(new CustomEvent(OPEN_TOOL_EVENT, { detail: tool }));

/**
 * The quiet way in by mouse, in the sidebar's foot: Search and Assistant,
 * then Terminal, Security and Keys, each with its key. `compact` is the
 * phone's top bar. The buttons are also the way in where a browser keeps
 * Cmd+I or Cmd+U for itself.
 */
export function ToolButtons({ compact = false }: { compact?: boolean }) {
  const mac = useMac();
  const all: { tool: AdminTool; label: string; key: string; shortcut: string }[] = [
    { tool: "spotlight", label: "Search", key: comboLabel("I", mac), shortcut: mac ? "Meta+I /" : "Control+I /" },
    { tool: "assistant", label: "Assistant", key: comboLabel("U", mac), shortcut: mac ? "Meta+U A" : "Control+U A" },
    { tool: "terminal", label: "Terminal", key: "t", shortcut: "T" },
    { tool: "security", label: "Security", key: "s", shortcut: "S" },
    { tool: "keys", label: "Keys", key: "?", shortcut: "Shift+?" },
  ];
  if (compact) {
    // On a phone's top bar, with no keyboard to speak of: the tools alone, without their keys.
    return (
      <div className="flex gap-0.5">
        {all.slice(0, 4).map((i) => (
          <button
            key={i.tool}
            type="button"
            onClick={() => openTool(i.tool)}
            className="flex h-8 items-center justify-center rounded-lg px-1.5 text-[12px] text-[color:var(--color-muted)] transition-colors hover:bg-[color:var(--color-canvas-soft)] hover:text-[color:var(--color-ink)]"
          >
            {i.tool === "assistant" ? "Ask" : i.label}
          </button>
        ))}
      </div>
    );
  }
  return (
    <>
      <div className="mb-1 grid grid-cols-2 gap-1">
        {all.slice(0, 2).map((i) => (
          <button
            key={i.tool}
            type="button"
            onClick={() => openTool(i.tool)}
            aria-label={i.label}
            aria-keyshortcuts={i.shortcut}
            className="flex h-8 items-center justify-center gap-1.5 rounded-lg px-2 text-[12px] text-[color:var(--color-muted)] transition-colors hover:bg-[color:var(--color-canvas-soft)] hover:text-[color:var(--color-ink)]"
          >
            <span>{i.label}</span>
            <span className="text-[11px] text-[color:var(--color-muted-soft)]" style={{ fontFamily: "var(--font-geist-mono), monospace" }} aria-hidden="true">
              {i.key}
            </span>
          </button>
        ))}
      </div>
      <ToolRow items={all.slice(2)} />
    </>
  );
}

function ToolRow({ items }: { items: { tool: AdminTool; label: string; key: string; shortcut: string }[] }) {
  return (
    <div className="mb-1 grid grid-cols-3 gap-1">
      {items.map((i) => (
        <button
          key={i.tool}
          type="button"
          onClick={() => openTool(i.tool)}
          aria-label={i.label}
          aria-keyshortcuts={i.shortcut}
          className="flex h-8 items-center justify-center gap-1.5 rounded-lg px-2 text-[12px] text-[color:var(--color-muted)] transition-colors hover:bg-[color:var(--color-canvas-soft)] hover:text-[color:var(--color-ink)]"
        >
          <span>{i.label}</span>
          <span className="text-[11px] text-[color:var(--color-muted-soft)]" style={{ fontFamily: "var(--font-geist-mono), monospace" }} aria-hidden="true">
            {i.key}
          </span>
        </button>
      ))}
    </div>
  );
}
