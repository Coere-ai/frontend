/** A sidebar the admin can widen: its CSS variable, saved key and bounds. */
export type SidebarSize = { cssVar: string; key: string; min: number; max: number; def: number };

export const NAV_SIZE: SidebarSize = { cssVar: "--admin-nav-w", key: "coere.admin.navWidth", min: 200, max: 360, def: 260 };
export const ASSISTANT_SIZE: SidebarSize = { cssVar: "--admin-assistant-w", key: "coere.admin.assistantWidth", min: 320, max: 640, def: 400 };

export const clamp = (n: number, s: SidebarSize) => Math.round(Math.min(s.max, Math.max(s.min, n)));

export function savedWidth(s: SidebarSize): number | null {
  try {
    const n = Number(window.localStorage.getItem(s.key));
    return n ? clamp(n, s) : null;
  } catch {
    return null;
  }
}

/**
 * Runs before the first paint (rendered inline at the top of the admin
 * frame), so a saved width is in place before anything is drawn and nothing
 * shifts. Not on <html>: React resets that element's attributes.
 */
/** The element that carries the width variables: the admin frame. */
export const FRAME_ID = "admin-frame";

export const SIDEBAR_WIDTH_SCRIPT = `try{var f=document.getElementById("${FRAME_ID}");${[NAV_SIZE, ASSISTANT_SIZE]
  .map((s) => `var n=+localStorage.getItem(${JSON.stringify(s.key)});if(n)f.style.setProperty(${JSON.stringify(s.cssVar)},Math.min(${s.max},Math.max(${s.min},n))+"px");`)
  .join("")}}catch(e){}`;
