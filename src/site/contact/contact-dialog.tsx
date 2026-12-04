"use client";

import { useEffect, useRef, useState } from "react";
import { siteConfig } from "@/lib/site";
import { useMessages } from "@/site/i18n/client";
import { CheckIcon, CopyIcon } from "@/site/ui/icons/interface-icons";
import { ContactForm } from "./contact-form";
import { CloseButton, MODAL_CARD, Modal } from "./modal";

type CopyState = "idle" | "copied" | "selected";

/**
 * Puts the address on the clipboard. Where the browser refuses clipboard
 * access, it selects the address on the page and tries the older copy
 * command; if that is refused too, the address stays selected for the
 * keyboard.
 */
async function copyAddress(node: HTMLElement | null): Promise<CopyState> {
  try {
    await navigator.clipboard.writeText(siteConfig.email);
    return "copied";
  } catch {
    if (!node) return "idle";
    const range = document.createRange();
    range.selectNodeContents(node);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    try {
      return document.execCommand("copy") ? "copied" : "selected";
    } catch {
      return "selected";
    }
  }
}

/**
 * "Get in touch": the Contact form (contact-form.tsx), which reaches the
 * admin panel's Inbox, and under it the founders' address with a Copy
 * button for anyone who would rather write. The form mounts only while the
 * pop up is open, so a page that never opens it asks the server nothing.
 */
export function ContactDialog({ open, subject, opener, onClose }: { open: boolean; subject: string; opener: HTMLElement | null; onClose: () => void }) {
  const t = useMessages("chrome");
  const c = t.contact;
  const addressRef = useRef<HTMLSpanElement>(null);
  const [copy, setCopy] = useState<CopyState>("idle");

  // "Copied" shows for a moment, then the button reads Copy again.
  useEffect(() => {
    if (copy !== "copied") return;
    const timer = setTimeout(() => setCopy("idle"), 1800);
    return () => clearTimeout(timer);
  }, [copy]);

  const close = () => {
    setCopy("idle");
    onClose();
  };

  return (
    <Modal open={open} onClose={close} opener={opener} labelledBy="contact-title" className="w-[560px]">
      <div data-theme="dark" className={`${MODAL_CARD} max-h-[calc(100dvh-32px)] overflow-y-auto p-6 sm:p-8`}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="contact-title" className="text-[26px] leading-tight font-semibold tracking-[-0.035em] text-white">
              {c.title}
            </h2>
            <p className="mt-2 text-[15px] leading-relaxed text-pretty text-white/60">{c.line}</p>
          </div>
          <div className="-mt-1 -mr-2">
            <CloseButton label={c.close} onClick={close} />
          </div>
        </div>

        <div className="mt-6">{open ? <ContactForm key={subject} subject={subject} onDone={close} /> : null}</div>

        <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/10 pt-5 text-[14px] text-white/55">
          <span>{c.orEmail}</span>
          <span className="sr-only">{c.address}</span>
          <span ref={addressRef} className="font-medium break-all text-white select-all">
            {siteConfig.email}
          </span>
          <button
            type="button"
            onClick={async () => setCopy(await copyAddress(addressRef.current))}
            className="inline-flex h-8 items-center gap-1.5 rounded-[10px] px-2.5 text-[13px] font-medium text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
          >
            {copy === "copied" ? <CheckIcon size={15} strokeWidth={2} /> : <CopyIcon size={15} />}
            {copy === "copied" ? t.common.copied : t.common.copy}
          </button>
        </div>
        <p aria-live="polite" className={`mt-2 text-[13px] text-white/50 ${copy === "selected" ? "" : "sr-only"}`}>
          {copy === "selected" ? c.selected : copy === "copied" ? t.common.copied : ""}
        </p>
      </div>
    </Modal>
  );
}
