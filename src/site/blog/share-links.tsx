"use client";

import { useEffect, useState } from "react";
import { LINKEDIN_URL } from "@/site/content/social";
import { CheckIcon } from "@/site/ui/icons/interface-icons";
import { LinkedInIcon } from "@/site/ui/icons/linkedin-icon";

/** A bare icon with room round it to tap: no circle, no ring, only the mark darkening on hover (brightening on a dark page). */
const BUTTON =
  "grid h-10 w-10 place-items-center rounded-md text-neutral-500 transition-colors hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-500 dark:text-white/60 dark:hover:text-white dark:focus-visible:outline-brand-300";

function LinkIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 13.5a4.5 4.5 0 0 0 6.4.4l2.6-2.6a4.5 4.5 0 0 0-6.4-6.4l-1.3 1.3" />
      <path d="M14 10.5a4.5 4.5 0 0 0-6.4-.4L5 12.7a4.5 4.5 0 0 0 6.4 6.4l1.3-1.3" />
    </svg>
  );
}

/**
 * Beside a post: copy its address, or open Coere's company page on
 * LinkedIn in a new tab. Nothing loads from LinkedIn until the reader asks.
 */
export function ShareLinks({ url, layout = "row" }: { url: string; layout?: "row" | "column" }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Without clipboard access the address is still in the address bar.
    }
  };

  return (
    <div className={`flex items-center gap-1 ${layout === "column" ? "flex-col" : ""}`}>
      <button type="button" onClick={copy} className={BUTTON} aria-label={copied ? "Link copied" : "Copy link"} title={copied ? "Link copied" : "Copy link"}>
        {copied ? <CheckIcon size={17} className="text-brand-600 dark:text-brand-300" /> : <LinkIcon />}
      </button>
      <a href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer" className={BUTTON} aria-label="Coere on LinkedIn" title="Coere on LinkedIn">
        <LinkedInIcon />
      </a>
      <span className="sr-only" aria-live="polite">
        {copied ? "Link copied" : ""}
      </span>
    </div>
  );
}
