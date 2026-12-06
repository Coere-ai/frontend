/**
 * Every cookie and storage key coere.ai and its product previews use: its
 * purpose, who sets it, how long it lasts, and whether the site needs it.
 * Drawn on /privacy#cookies. cookies.test.ts reads the code for every cookie
 * set and every storage write and fails on one this list leaves out, so a new
 * one ships with its row.
 */

export type StorageKind = "cookie" | "localStorage" | "sessionStorage" | "indexedDB";

/** Necessary rows are always on. The other two follow the cookie settings. */
export type CookieCategory = "necessary" | "analytics" | "booking";

export type CookieRow = {
  /** As it appears in the browser. A part in angle brackets stands for a value that varies. */
  name: string;
  kind: StorageKind;
  category: CookieCategory;
  purpose: string;
  setBy: string;
  lasts: string;
  /** Matches the real names when `name` has a varying part. */
  pattern?: RegExp;
};

export const cookieRows: CookieRow[] = [
  {
    name: "coere_consent",
    kind: "cookie",
    category: "necessary",
    purpose: "Remembers your cookie choice: whether site statistics and the booking calendar may run, and when you chose.",
    setBy: "coere.ai, when you choose in the cookie banner or Cookie settings",
    lasts: "180 days, then the banner asks again",
  },
  {
    name: "sb-<project>-auth-token",
    kind: "cookie",
    category: "necessary",
    purpose: "Keeps you signed in to your Coere account. A long session is split into numbered parts (.0, .1). Scripts cannot read it.",
    setBy: "coere.ai, through its sign in service Supabase, when you sign in",
    lasts: "400 days, or until you sign out",
    pattern: /^sb-[a-z0-9-]+-auth-token(?:\.\d+)?$/,
  },
  {
    name: "coere_signed_in",
    kind: "cookie",
    category: "necessary",
    purpose: "Says this browser is signed in, so the menu shows Dashboard instead of Log in. It grants nothing.",
    setBy: "coere.ai, when you sign in",
    lasts: "400 days, or until you sign out",
  },
  {
    name: "coere_ext",
    kind: "cookie",
    category: "necessary",
    purpose: "The id of the Coere extension this browser connected, so the dashboard can open it.",
    setBy: "coere.ai, when you connect the extension or open the dashboard",
    lasts: "400 days, or until you sign out",
  },
  {
    name: "coere_device",
    kind: "cookie",
    category: "necessary",
    purpose: "A random id for this browser, signed by coere.ai. It lets each device make one account, and lets a device you confirmed with an email code sign in without a new code. It holds nothing about you.",
    setBy: "coere.ai, when you sign up or sign in",
    lasts: "400 days",
  },
  {
    name: "coere_google",
    kind: "cookie",
    category: "necessary",
    purpose: "Holds where to go next while you continue with Google, sealed so only coere.ai can read it.",
    setBy: "coere.ai, when you press Continue with Google",
    lasts: "10 minutes, or until Google sends you back",
  },
  {
    name: "coere_pending",
    kind: "cookie",
    category: "necessary",
    purpose: "Holds a sign up, sign in or password reset while you type the code from your email, sealed so only coere.ai can read it.",
    setBy: "coere.ai, when it sends you a code",
    lasts: "15 minutes, or until the step is done",
  },
  {
    name: "coere_connect",
    kind: "cookie",
    category: "necessary",
    purpose: "Notes that you just signed in or made your account on the way to connect Coere, so the connect page can finish without a press. It holds the connect request's random state and nothing about you. Scripts cannot read it.",
    setBy: "coere.ai, when you sign in or sign up from the page Coere opens to connect",
    lasts: "15 minutes, or until Coere connects",
  },
  {
    name: "coere_growth",
    kind: "cookie",
    category: "necessary",
    purpose: "Holds an invite or a friend's referral until you make your account. Sealed so only coere.ai can read it.",
    setBy: "coere.ai, when you open an invite or referral link",
    lasts: "30 days, or until you make your account",
  },
  {
    name: "coere_stats",
    kind: "cookie",
    category: "necessary",
    purpose: "Keeps the site's operator signed in to its admin pages. Visitors never get it.",
    setBy: "coere.ai, when the operator signs in to /admin",
    lasts: "12 hours",
  },
  {
    name: "coere.admin.dbmap.positions.v1",
    kind: "localStorage",
    category: "necessary",
    purpose: "Remembers where the site's operator dragged the tables on the admin database map. Visitors never get it.",
    setBy: "coere.ai, on the admin Database page",
    lasts: "Until the operator resets the layout or clears this site's data",
  },
  {
    name: "coere.admin.navWidth",
    kind: "localStorage",
    category: "necessary",
    purpose: "Remembers how wide the site's operator made the admin sidebar. Visitors never get it.",
    setBy: "coere.ai, when the operator drags the admin sidebar's edge",
    lasts: "Until the operator sets it back to its usual width or clears this site's data",
  },
  {
    name: "coere.admin.assistantWidth",
    kind: "localStorage",
    category: "necessary",
    purpose: "Remembers how wide the site's operator made the admin assistant. Visitors never get it.",
    setBy: "coere.ai, when the operator drags the admin assistant's edge",
    lasts: "Until the operator sets it back to its usual width or clears this site's data",
  },
  {
    name: "site.vid",
    kind: "localStorage",
    category: "analytics",
    purpose: "A random id that tells a returning browser from a new one in the site statistics. It is never joined to an account.",
    setBy: "coere.ai, only after you allow site statistics",
    lasts: "395 days, then a new id. Deleted at once when you turn site statistics off",
  },
  {
    name: "coere_vid",
    kind: "localStorage",
    category: "analytics",
    purpose: "The older form of the site statistics id. It is left alone until you choose, then moved into site.vid if you allow site statistics, and deleted if you do not.",
    setBy: "coere.ai, before the cookie banner existed",
    lasts: "Until your cookie choice",
  },
  {
    name: "coere.dashboard.reloaded",
    kind: "sessionStorage",
    category: "necessary",
    purpose: "Notes that the dashboard page already reloaded once to find the extension, so it never reloads in a loop.",
    setBy: "coere.ai, on the dashboard",
    lasts: "Until you close the tab",
  },
  {
    name: "coere.connect.auto",
    kind: "sessionStorage",
    category: "necessary",
    purpose: "Notes which connect request this tab already connected on its own, so reloading the connect page never connects twice. It holds only that request's random state.",
    setBy: "coere.ai, on the page Coere opens to connect",
    lasts: "Until you close the tab",
  },
  {
    name: "coere-invite-opening",
    kind: "sessionStorage",
    category: "necessary",
    purpose: "Notes that this tab already played a personal invite page's opening, so it shows the page at once next time. It holds no code and no name.",
    setBy: "coere.ai, on a personal invite page",
    lasts: "Until you close the tab",
  },
  {
    name: "coere-console",
    kind: "indexedDB",
    category: "necessary",
    purpose: "Holds the made up memory the product previews on our pages show. It holds nothing about you and no id.",
    setBy: "coere.ai, when a page with a live product preview loads",
    lasts: "Until you clear this site's data",
  },
  {
    name: "coere.memory.view",
    kind: "localStorage",
    category: "necessary",
    purpose: "Remembers whether a product preview shows the memory as a graph or a list. It holds no id.",
    setBy: "coere.ai, in the product previews",
    lasts: "Until you clear this site's data",
  },
  {
    name: "coere.solution.scope",
    kind: "localStorage",
    category: "necessary",
    purpose: "Remembers the scope (All, Company or Clients) picked in a product preview. It holds no id.",
    setBy: "coere.ai, in the product previews",
    lasts: "Until you clear this site's data",
  },
  {
    name: "Cal.com cookies",
    kind: "cookie",
    category: "booking",
    purpose: "Run the booking calendar in Book a demo. Cal.com also receives your IP address. See Cal.com's privacy policy for each cookie.",
    setBy: "Cal.com, on app.cal.com, only after you allow the booking calendar or press Load Cal.com",
    lasts: "As Cal.com sets them",
  },
];

/** The row for a cookie or storage key, matching varying names by pattern. */
export function rowFor(name: string, kind: StorageKind): CookieRow | undefined {
  return cookieRows.find((r) => r.kind === kind && (r.name === name || r.pattern?.test(name)));
}

export const COOKIE_KIND_LABEL: Record<StorageKind, string> = {
  cookie: "Cookie",
  localStorage: "Local storage",
  sessionStorage: "Session storage",
  indexedDB: "IndexedDB",
};

export const COOKIE_CATEGORY_LABEL: Record<CookieCategory, string> = {
  necessary: "needed, always on",
  analytics: "site statistics, only if you allow them",
  booking: "booking calendar, only if you allow it",
};
