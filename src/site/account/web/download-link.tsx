"use client";

import { useState, type MouseEvent, type ReactNode } from "react";

import { downloadLine, type DownloadFailure, type DownloadKind } from "@/lib/account/download-line";

import { rowButtonClass } from "./rows";

/**
 * Download my data and Download memory file. The link works with no
 * script; with script the page fetches the file itself, so a refusal (signed
 * out, the hourly limit, no copy, coere.ai down) shows a line under the
 * button instead of a failed download in the browser's list.
 *
 * `data` saves the streamed JSON answer. `memory` asks for the 60 second
 * link as JSON and then opens it, and Storage sends the file.
 */
export function DownloadLink({ kind, href, children }: { kind: DownloadKind; href: string; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const fail = (f: DownloadFailure) => setError(downloadLine(kind, f));
    try {
      const res = await fetch(kind === "memory" ? `${href}?link=1` : href, { credentials: "same-origin", cache: "no-store" }).catch(() => null);
      if (!res) return fail("offline");
      if (!res.ok) return fail({ status: res.status, retryAfter: res.headers.get("retry-after") });
      if (kind === "memory") {
        const body = (await res.json().catch(() => null)) as { url?: unknown } | null;
        if (typeof body?.url !== "string") return fail({ status: 503 });
        window.location.assign(body.url);
        return;
      }
      const blob = await res.blob().catch(() => null);
      if (!blob) return fail("broken");
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "coere-account.json";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex max-w-full shrink-0 flex-col items-start gap-1 sm:items-end">
      <a href={href} download onClick={onClick} aria-busy={busy} className={`${rowButtonClass} ${busy ? "opacity-60" : ""}`}>
        {children}
      </a>
      <p role="status" aria-live="polite" className={error ? "max-w-[36ch] px-4 text-[13px] text-red-600 sm:text-right dark:text-red-400" : "sr-only"}>
        {error ?? ""}
      </p>
    </div>
  );
}
