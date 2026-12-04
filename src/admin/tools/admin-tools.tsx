"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import { trapTab } from "./focus";
import { OPEN_TOOL_EVENT, toolForKey, type AdminTool } from "./hotkeys";

// Loaded on first use, so no admin page pays for them until a key opens one.
const Terminal = dynamic(() => import("../terminal/terminal").then((m) => m.Terminal), { ssr: false });
const QuickSecurity = dynamic(() => import("./quick-security").then((m) => m.QuickSecurity), { ssr: false });

export const SHORTCUTS: readonly { key: string; what: string }[] = [
  { key: "t", what: "Open the terminal" },
  { key: "s", what: "Quick security: find and block" },
  { key: "?", what: "Show these keys" },
  { key: "Esc", what: "Close" },
];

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
        className="w-full max-w-[340px] rounded-xl border p-5"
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
          {SHORTCUTS.map((s) => (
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
 * The panel's keyboard tools, mounted once in the admin frame: t opens the
 * terminal, s the quick security panel, ? the list of keys. The sidebar's
 * buttons open them by mouse through OPEN_TOOL_EVENT. Focus goes back where
 * it was when a tool closes.
 */
export function AdminTools() {
  const [open, setOpen] = useState<AdminTool | null>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const show = (tool: AdminTool) => {
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen(tool);
    };
    const onKey = (e: KeyboardEvent) => {
      const dialogOpen = open !== null || !!document.querySelector('[aria-modal="true"]');
      const tool = toolForKey(e, e.target as Element | null, dialogOpen);
      if (!tool) return;
      e.preventDefault();
      show(tool);
    };
    const onOpen = (e: Event) => {
      const tool = (e as CustomEvent<AdminTool>).detail;
      if (open === null && (tool === "terminal" || tool === "security" || tool === "keys")) show(tool);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_TOOL_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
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

  const close = () => {
    setOpen(null);
    const el = returnTo.current;
    returnTo.current = null;
    // After the dialog is gone, so the focus lands on the page.
    requestAnimationFrame(() => (el && document.contains(el) ? el.focus() : undefined));
  };

  if (open === "terminal") return <Terminal onClose={close} />;
  if (open === "security") return <QuickSecurity onClose={close} />;
  if (open === "keys") return <KeysList onClose={close} />;
  return null;
}

const openTool = (tool: AdminTool) => window.dispatchEvent(new CustomEvent(OPEN_TOOL_EVENT, { detail: tool }));

/** The quiet way in by mouse, in the sidebar's foot: Terminal, Security and Keys, each with its key. `compact` is the phone's top bar. */
export function ToolButtons({ compact = false }: { compact?: boolean }) {
  const all: { tool: AdminTool; label: string; key: string }[] = [
    { tool: "terminal", label: "Terminal", key: "t" },
    { tool: "security", label: "Security", key: "s" },
    { tool: "keys", label: "Keys", key: "?" },
  ];
  // On a phone's top bar, with no keyboard to speak of: the two tools alone, without their keys.
  const items = compact ? all.slice(0, 2) : all;
  return (
    <div className={compact ? "flex gap-1" : "mb-1 grid grid-cols-3 gap-1"}>
      {items.map((i) => (
        <button
          key={i.tool}
          type="button"
          onClick={() => openTool(i.tool)}
          aria-label={i.label}
          aria-keyshortcuts={i.key === "?" ? "Shift+?" : i.key.toUpperCase()}
          className="flex h-8 items-center justify-center gap-1.5 rounded-lg px-2 text-[12px] text-[color:var(--color-muted)] transition-colors hover:bg-[color:var(--color-canvas-soft)] hover:text-[color:var(--color-ink)]"
        >
          <span>{i.label}</span>
          {compact ? null : (
            <span className="text-[11px] text-[color:var(--color-muted-soft)]" style={{ fontFamily: "var(--font-geist-mono), monospace" }} aria-hidden="true">
              {i.key}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
