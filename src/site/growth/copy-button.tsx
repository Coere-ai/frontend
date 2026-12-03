"use client";

import { useState } from "react";

/**
 * A quiet Copy button: the text goes to the clipboard and the label says
 * Copied for 2 seconds. `onCopied` runs after, for a count.
 */
export function CopyButton({ text, label, done, className, onCopied }: { text: string; label: string; done: string; className?: string; onCopied?: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
          onCopied?.();
        } catch {
          setCopied(false);
        }
      }}
    >
      <span aria-live="polite">{copied ? done : label}</span>
    </button>
  );
}
