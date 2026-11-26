import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { referrerOnce } from "@/site/tracker/view-referrer";

import { safeReferrer } from "../ingest/validate";
import { storedReferrer } from "../referrers";
import { referrerBreakdown } from "./rollups";
import type { VisitRow } from "./rows";

const SITE = "https://www.coere.ai";
const HOST = "www.coere.ai";

function visit(referrer: string | null, n: number): VisitRow {
  return {
    session_id: `s${n}`,
    visitor_id: "v1",
    path: "/",
    referrer,
    device: null,
    browser: null,
    os: null,
    country: null,
    region: null,
    city: null,
    latitude: null,
    longitude: null,
    duration_seconds: 0,
    max_scroll: 0,
    converted: false,
    cta_clicks: 0,
    created_at: "2026-11-26T00:00:00Z",
  };
}

/** One document's tracked views, through the tracker, the ingest and into the stored rows. */
function stored(documentReferrer: string, pages: number): VisitRow[] {
  const send = referrerOnce();
  return Array.from({ length: pages }, (_, n) => visit(storedReferrer(safeReferrer(send(documentReferrer, SITE)), HOST), n));
}

describe("referrerBreakdown", () => {
  it("counts a three page visit from Google as Google once, with no Direct row", () => {
    const rows = referrerBreakdown(stored("https://www.google.com/search?q=memory", 3));
    assert.deepEqual(rows.map((r) => [r.label, r.views]), [["Google", 1]]);
  });

  it("ranks sources by visits, not by how many pages their visitors read", () => {
    const rows = referrerBreakdown([...stored("https://news.ycombinator.com/item", 5), ...stored("https://www.google.com/", 1), ...stored("https://www.google.com/", 1), ...stored("", 2)]);
    assert.deepEqual(rows.map((r) => [r.label, r.views]), [["Google", 2], ["Hacker News", 1], ["Direct", 1]]);
    assert.equal(rows[0]!.share, 0.5);
  });

  it("leaves out a full load from one of the site's own links, on any host that serves it", () => {
    assert.equal(storedReferrer("localhost:3000", "localhost:3000"), "coere.ai");
    assert.equal(storedReferrer("www.google.com", HOST), "www.google.com");
    assert.equal(storedReferrer(null, HOST), null);
    const rows = referrerBreakdown([visit("coere.ai", 1), visit("www.coere.ai", 2), visit("t.co", 3)]);
    assert.deepEqual(rows.map((r) => [r.label, r.views]), [["X (Twitter)", 1]]);
  });
});
