"use client";

import { AnimatePresence, m } from "motion/react";
import type { KeyboardEvent, MouseEvent } from "react";
import type { NavTabId } from "@/site/content/navigation";
import { MeasuredHeight } from "./measured-height";
import { PanelFor } from "./panels";
import { FOCUSABLE, panelTabExit } from "./use-menu";

const ease = [0.22, 1, 0.36, 1] as const;

/**
 * The dark glass card that drops under the glass bar, the bar's width with
 * the same soft corners. It wipes open from the top, glides to each menu's
 * height, and crossfades between menus. Its top padding is a clear bridge
 * from the tabs, so the pointer never falls into a gap. Following any link
 * inside closes it. Opened from a tab's menu button, its first link takes
 * focus once that menu's body is drawn (`focusInto`), and Tab past its
 * last link or before its first leaves by the tab it belongs to
 * (`onTabOut`), as if the panel sat right after that tab.
 */
export function MegaPanel({
  open,
  focusInto,
  onFocused,
  onTabOut,
  onEnter,
  onLeave,
  onNavigate,
}: {
  open: NavTabId | null;
  focusInto: NavTabId | null;
  onFocused: () => void;
  onTabOut: (to: "after" | "opener") => void;
  onEnter: () => void;
  onLeave: () => void;
  onNavigate: () => void;
}) {
  function closeOnLink(event: MouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("a")) onNavigate();
  }

  function tabOut(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const stops = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const to = panelTabExit(stops.length, stops.indexOf(document.activeElement as HTMLElement), event.shiftKey);
    if (!to) return;
    event.preventDefault();
    onTabOut(to);
  }

  // A menu body is drawn after the last one fades, so focus moves in when its own body mounts.
  function focusFirst(node: HTMLDivElement | null, id: NavTabId) {
    if (!node || focusInto !== id) return;
    node.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    onFocused();
  }

  return (
    <AnimatePresence>
      {open ? (
        <m.div
          id="site-menu"
          key="panel"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.24, ease }}
          onMouseEnter={onEnter}
          onMouseLeave={onLeave}
          onClick={closeOnLink}
          onKeyDown={tabOut}
          className="absolute inset-x-0 top-full hidden pt-2 lg:block"
        >
          {/* --u-color turns the hover lines white; the header sits outside the dark page theme. */}
          <div className="overflow-hidden rounded-[20px] border border-white/10 bg-[#12111b]/95 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_30px_80px_-30px_rgba(0,0,0,0.8)] backdrop-blur-xl [--u-color:#fff]">
            <MeasuredHeight>
              <AnimatePresence mode="wait" initial={false}>
                <m.div
                  key={open}
                  ref={(node: HTMLDivElement | null) => focusFirst(node, open)}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18, ease }}
                  className="px-8 py-9 xl:px-10"
                >
                  <PanelFor id={open} />
                </m.div>
              </AnimatePresence>
            </MeasuredHeight>
          </div>
        </m.div>
      ) : null}
    </AnimatePresence>
  );
}

/** A dim dark veil over the page while a menu is open; clicking it closes the menu. */
export function MenuBackdrop({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <AnimatePresence>
      {visible ? (
        <m.div
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          onClick={onClose}
          className="fixed inset-0 -z-10 hidden bg-[#0b0a12]/50 backdrop-blur-[2px] lg:block"
        />
      ) : null}
    </AnimatePresence>
  );
}
