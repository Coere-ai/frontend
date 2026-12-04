"use client";

import { useMemo, useState } from "react";

import { aiPrompt } from "@/lib/email/campaign/prompt";

import { Button, fieldClass, fieldStyle, Label } from "../controls";

import { copyText } from "./image-bank";

/**
 * "Copy prompt for your AI": a full prompt to have any AI write an email
 * for this system, with the rules, variables, colours, voice and every
 * image in the bank. What the email is for goes in first, if typed. The
 * prompt shows read only below, so the admin sees what they copy.
 */
export function PromptBox() {
  const [brief, setBrief] = useState("");
  const [copied, setCopied] = useState(false);
  const prompt = useMemo(() => aiPrompt(brief), [brief]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[240px] flex-1">
          <Label htmlFor="prompt-brief">What the email is for (optional)</Label>
          <input
            id="prompt-brief"
            value={brief}
            maxLength={600}
            placeholder="Invite the waitlist to install Coere, with one button to the install page."
            onChange={(e) => {
              setBrief(e.target.value);
              setCopied(false);
            }}
            className={fieldClass}
            style={fieldStyle}
          />
        </div>
        <Button
          type="button"
          strong
          onClick={async () => {
            setCopied(await copyText(prompt));
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? "Copied" : "Copy prompt for your AI"}
        </Button>
      </div>
      <p className="text-[12px] text-[color:var(--color-muted)]">Paste it into your own AI. It answers with a subject, a preheader and the HTML; paste those into a new template here and check the preview.</p>
      <label htmlFor="prompt-text" className="sr-only">
        The prompt
      </label>
      <textarea
        id="prompt-text"
        readOnly
        value={prompt}
        rows={18}
        className="w-full rounded-xl border px-4 py-3 font-mono text-[12px] leading-relaxed text-[color:var(--color-ink)] outline-none"
        style={{ borderColor: "var(--color-border)", background: "var(--color-sidebar)" }}
        onFocus={(e) => e.currentTarget.select()}
      />
    </div>
  );
}
