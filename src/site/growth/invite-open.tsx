"use client";

import { useEffect } from "react";

/**
 * Tells coere.ai the invite was opened, once, by script, so link previews
 * and crawlers that only read the page are never counted. The server keeps
 * a live invite in the growth cookie. It carries the campaign the address
 * named, which the server checks again.
 */
export function InviteOpen({ code }: { code: string }) {
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const utm = { source: q.get("utm_source") ?? undefined, medium: q.get("utm_medium") ?? undefined, campaign: q.get("utm_campaign") ?? undefined };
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
