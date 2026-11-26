/**
 * The referrer a page view sends. document.referrer names the page before
 * this document, and a client navigation inside the site does not change
 * it, so only the document's first tracked view sends it. Every view after
 * sends `here`, this site's own origin, because the page before it was one
 * of ours. The ingest stores that as the site's own host and the Referrers
 * breakdown leaves it out (lib/analytics/referrers.ts), so the outside site
 * is credited once per visit and in-site pages are not counted as Direct,
 * which means typed the address. Pure apart from the closure, so the tests
 * pin it.
 */
export function referrerOnce(): (referrer: string, here: string) => string | null {
  let sent = false;
  return (referrer, here) => {
    if (sent) return here || null;
    sent = true;
    return referrer || null;
  };
}
