/**
 * The referrer a page view sends. document.referrer names the page before
 * this document, and a client navigation inside the site does not change
 * it, so only the document's first tracked view sends it; every view after
 * sends null and the outside site is credited once per visit, not once per
 * page. Pure apart from the closure, so the tests pin it.
 */
export function referrerOnce(): (referrer: string) => string | null {
  let sent = false;
  return (referrer) => {
    if (sent) return null;
    sent = true;
    return referrer || null;
  };
}
