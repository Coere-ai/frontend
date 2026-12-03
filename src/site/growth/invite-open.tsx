"use client";

import { useEffect } from "react";

import { readUtm } from "@/lib/growth/utm";

/**
 * Tells coere.ai the invite was opened, once, by script, so link previews
 * and crawlers that only read the page are never counted. The server keeps
 * a live invite in the growth cookie. It carries the campaign the address
 * named, cleaned here the way the server cleans it (utm.ts), so a long or
 * odd campaign is left out and never costs the open; the server checks it
 * again.
 */
/** Codes this page load already posted, so a remount (React runs effects twice in development) posts once. */
const posted = new Set<string>();

export function InviteOpen({ code }: { code: string }) {
  useEffect(() => {
    if (posted.has(code)) return;
    posted.add(code);
    const q = new URLSearchParams(location.search);
    const utm = readUtm((name) => q.get(name)) ?? undefined;
    void fetch("/api/growth/open", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "invite", code, utm }),
      keepalive: true,
      credentials: "same-origin",
    }).catch(() => undefined);
  }, [code]);
  return null;
}
