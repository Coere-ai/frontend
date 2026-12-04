/**
 * Which connect request this tab already connected on its own, in
 * sessionStorage, so a reload never sends it again without a press
 * (auto.ts). It holds only the request's random state. Browser only.
 */

export const AUTO_TRIED_KEY = "coere.connect.auto";

/** True when this tab already tried this request on its own. */
export function triedHere(state: string): boolean {
  try {
    return sessionStorage.getItem(AUTO_TRIED_KEY) === state;
  } catch {
    return false;
  }
}

/**
 * Notes the try before it starts. False when the browser keeps no session
 * storage: the page then shows the button instead, since it could not
 * tell a reload from a first visit.
 */
export function markTried(state: string): boolean {
  try {
    sessionStorage.setItem(AUTO_TRIED_KEY, state);
    return sessionStorage.getItem(AUTO_TRIED_KEY) === state;
  } catch {
    return false;
  }
}
