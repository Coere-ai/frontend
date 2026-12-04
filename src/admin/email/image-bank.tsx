"use client";

import { useState } from "react";

import { EMAIL_IMAGES, formatBytes, imageTag, type EmailImage } from "@/lib/email/campaign/images";

/**
 * The image bank as a grid: each picture on the background it is drawn
 * for, its name, the size to show it at, its file size and what it is for,
 * with Copy URL and Insert (an <img> tag with the size and alt text at the
 * editor's caret). The thumbnails load from this site.
 */

/** Transparent pictures sit on a pale panel, the background most emails give them. */
const PALE = "#eceef6";

function backdrop(i: EmailImage): string {
  if (i.on === "dark") return "#1b1e86";
  if (i.on === "light") return "#ffffff";
  return PALE;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const small = "rounded-md border px-2 py-1 text-[12px] transition-colors hover:bg-[color:var(--color-raised)] disabled:opacity-50";
const smallStyle = { borderColor: "var(--color-border)", color: "var(--color-ink)", background: "var(--color-canvas-soft)" } as const;

export function ImageBank({ onInsert }: { onInsert?: (tag: string) => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3" aria-label="Email images">
      {EMAIL_IMAGES.map((i) => (
        <li key={i.name} className="flex flex-col overflow-hidden rounded-xl border" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
          <div className="flex h-28 items-center justify-center p-3" style={{ background: backdrop(i) }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the bank's own files, shown at their natural ratio */}
            <img src={`/email/${i.name}`} alt={i.alt || `${i.name}, a divider`} className="max-h-full max-w-full object-contain" style={{ width: i.width > 240 ? "100%" : Math.min(i.width, 120), height: "auto" }} />
          </div>
          <div className="flex flex-1 flex-col gap-1.5 border-t p-3" style={{ borderColor: "var(--color-border)" }}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate font-mono text-[12px] text-[color:var(--color-ink)]">{i.name}</span>
              <span className="shrink-0 font-mono text-[11px] text-[color:var(--color-muted-soft)] tabular-nums">
                {i.width} × {i.height}, {formatBytes(i.bytes)}
              </span>
            </div>
            <p className="text-[12px] leading-snug text-[color:var(--color-muted)]">{i.use}</p>
            <div className="mt-auto flex gap-2 pt-1.5">
              <button
                type="button"
                className={small}
                style={smallStyle}
                onClick={async () => {
                  if (await copyText(i.url)) {
                    setCopied(i.name);
                    setTimeout(() => setCopied((c) => (c === i.name ? null : c)), 1600);
                  }
                }}
              >
                {copied === i.name ? "Copied" : "Copy URL"}
              </button>
              {onInsert ? (
                <button type="button" className={small} style={smallStyle} onClick={() => onInsert(imageTag(i))}>
                  Insert
                </button>
              ) : null}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
