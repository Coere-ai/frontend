/**
 * The mark that the person signed in or made their account on the way to
 * /connect (docs/accounts.md section 4, step 4). Sign in and sign up set
 * the `coere_connect` cookie, holding the connect request's state, when
 * their `next` is a /connect address; the connect page reads it as a clear
 * wish to connect this request, even when Coere names another account. The
 * cookie is HttpOnly, so a page script cannot set it, and lives 15 minutes.
 * Pure, so the page, the actions and the tests agree on it.
 */

export const CONNECT_INTENT_COOKIE = "coere_connect";

/** 15 minutes: the time to sign up with an email code, well inside Coere's 30 minute pending record. */
export const CONNECT_INTENT_MAX_AGE = 15 * 60;

const STATE = /^[A-Za-z0-9_-]{22}$/;

/** The state of a /connect `next` address, or null for any other address. */
export function connectStateOf(next: string): string | null {
  let url: URL;
  try {
    url = new URL(next, "https://here.invalid");
  } catch {
    return null;
  }
  if (url.origin !== "https://here.invalid" || url.pathname !== "/connect") return null;
  const states = url.searchParams.getAll("state");
  return states.length === 1 && STATE.test(states[0]) ? states[0] : null;
}

/** Whether the cookie marks this very request. */
export function intentFor(cookie: string | undefined, state: string): boolean {
  return typeof cookie === "string" && STATE.test(cookie) && cookie === state;
}
