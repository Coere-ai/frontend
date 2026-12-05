"use client";

/**
 * Going to a registry entry from Spotlight or an assistant link: open its
 * page with a client navigation, wait for the anchor to render (the pages
 * load their data first), scroll it into view and light it with a calm
 * outline that fades once (stats.css, .admin-jump). The page keeps the
 * range picked last on it (range-memory.ts).
 */

const WAIT_MS = 12_000;
const LIGHT_MS = 2_600;

/** Only the panel's own pages, never another site or a script URL. */
export function safeAdminHref(href: string): { path: string; anchor: string | null } | null {
  if (typeof href !== "string" || href.length > 300) return null;
  const m = /^(\/admin(?:\/[a-z0-9-]+)*)(?:#([a-z0-9-]{1,120}))?$/.exec(href);
  return m ? { path: m[1]!, anchor: m[2] ?? null } : null;
}

let pending = 0;
let wanted: string | null = null;

/** Fired on window with the anchor as its detail when a jump starts waiting for it. */
export const JUMP_WANTED_EVENT = "admin-jump-wanted";

/**
 * The anchor a jump is waiting for, or null. A page whose tabs hide some
 * anchors (Dev's Builds tab) reads it when it opens, and hears
 * JUMP_WANTED_EVENT while open, to show the tab that holds the anchor.
 */
export function wantedAnchor(): string | null {
  return wanted;
}

function light(el: HTMLElement): void {
  // A figure kept behind a disclosure ("More figures") opens with it.
  for (let p = el.parentElement; p; p = p.parentElement) if (p instanceof HTMLDetailsElement) p.open = true;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const block = el.offsetHeight > window.innerHeight * 0.6 ? "start" : "center";
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block });
  el.classList.remove("admin-jump");
  // Restart the fade when the same anchor is picked twice in a row.
  void el.offsetWidth;
  el.classList.add("admin-jump");
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
  // A spot that does something when found (a table in the Database page's browser opens) listens for this.
  el.dispatchEvent(new CustomEvent("admin-jump", { bubbles: true }));
  window.setTimeout(() => el.classList.remove("admin-jump"), LIGHT_MS);
}

/** Waits for the anchor on the page now showing, then lights it. A newer jump cancels an older one. */
function lightWhenReady(anchor: string, ticket: number): void {
  const started = performance.now();
  const step = () => {
    if (ticket !== pending) return;
    const el = document.getElementById(anchor);
    if (el) {
      wanted = null;
      return light(el);
    }
    if (performance.now() - started < WAIT_MS) requestAnimationFrame(step);
    else wanted = null;
  };
  requestAnimationFrame(step);
}

export interface Navigator {
  push(href: string, options?: { scroll?: boolean }): void;
}

/** Goes to `href` (a page, with an anchor or not). False when it is not one of the panel's pages. */
export function jumpTo(href: string, router: Navigator): boolean {
  const target = safeAdminHref(href);
  if (!target) return false;
  const ticket = ++pending;
  const here = window.location.pathname === target.path;
  if (!here) router.push(target.path, { scroll: !target.anchor });
  else if (!target.anchor) window.scrollTo({ top: 0, behavior: "smooth" });
  if (target.anchor) {
    wanted = target.anchor;
    window.dispatchEvent(new CustomEvent(JUMP_WANTED_EVENT, { detail: target.anchor }));
    lightWhenReady(target.anchor, ticket);
  }
  return true;
}
