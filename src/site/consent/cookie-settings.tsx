"use client";

import { useId } from "react";

import type { Consent, Purpose } from "@/lib/consent/consent";
import { CloseButton, MODAL_CARD, Modal } from "@/site/contact/modal";
import { useMessages } from "@/site/i18n/client";
import Link from "@/site/i18n/link";

import { openCookieSettings } from "./use-consent";

export type Draft = Record<Purpose, boolean>;

/** The banner's three buttons and the dialog's save share one look, so no choice is louder than another. */
export const CHOICE_BUTTON =
  "inline-flex h-11 min-w-0 items-center justify-center rounded-[12px] border border-white/15 bg-white/[0.07] px-3 text-[14px] font-medium text-white transition-colors hover:bg-white/[0.14] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400";

function Switch({ checked, disabled, onChange, labelledBy, describedBy }: { checked: boolean; disabled: boolean; onChange: (next: boolean) => void; labelledBy: string; describedBy: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border border-white/20 bg-white/10 transition-colors aria-checked:border-brand-400 aria-checked:bg-brand-500 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
    >
      <span aria-hidden="true" className={`absolute top-[3px] size-5 rounded-full bg-white transition-[left] ${checked ? "left-[23px]" : "left-[3px]"}`} />
    </button>
  );
}

function Row({ id, title, line, children }: { id: string; title: string; line: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-5 border-t border-white/10 py-4">
      <div className="min-w-0">
        <p id={`${id}-title`} className="text-[15px] font-medium text-white">
          {title}
        </p>
        <p id={`${id}-line`} className="mt-1 text-[14px] leading-relaxed text-white/60">
          {line}
        </p>
      </div>
      <div className="pt-0.5">{children}</div>
    </div>
  );
}

/**
 * The cookie settings: what is always on, a switch for each optional
 * purpose, and Save. Opened by Choose in the banner with every switch off,
 * and by Cookie settings (footer, privacy policy, /account) with the stored
 * choice. With Global Privacy Control or Do Not Track the switches stay off
 * and say why.
 */
export function CookieSettingsDialog({
  open,
  consent,
  draft,
  onDraft,
  onSave,
  onClose,
  opener,
}: {
  open: boolean;
  consent: Consent | null;
  draft: Draft;
  onDraft: (next: Draft) => void;
  onSave: () => void;
  onClose: () => void;
  opener: HTMLElement | null;
}) {
  const t = useMessages("chrome").consent;
  const id = useId();
  const signal = consent?.signal ?? null;
  return (
    <Modal open={open} onClose={onClose} opener={opener} labelledBy={`${id}-title`} className="w-[560px]">
      <div className={`${MODAL_CARD} flex max-h-[calc(100dvh-32px)] flex-col overflow-y-auto`}>
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-2">
          <div className="min-w-0">
            <h2 id={`${id}-title`} className="text-[19px] font-semibold tracking-[-0.03em] text-white">
              {t.settingsTitle}
            </h2>
            <p className="mt-1.5 text-[14px] leading-relaxed text-white/60">{t.settingsLine}</p>
          </div>
          <CloseButton label={t.close} onClick={onClose} />
        </div>
        <div className="px-6">
          <Row id={`${id}-n`} title={t.necessaryTitle} line={t.necessaryLine}>
            <span className="text-[13px] whitespace-nowrap text-white/55">{t.alwaysOn}</span>
          </Row>
          <Row id={`${id}-a`} title={t.analyticsTitle} line={t.analyticsLine}>
            <Switch checked={!signal && draft.analytics} disabled={Boolean(signal)} onChange={(analytics) => onDraft({ ...draft, analytics })} labelledBy={`${id}-a-title`} describedBy={`${id}-a-line`} />
          </Row>
          <Row id={`${id}-b`} title={t.bookingTitle} line={t.bookingLine}>
            <Switch checked={!signal && draft.booking} disabled={Boolean(signal)} onChange={(booking) => onDraft({ ...draft, booking })} labelledBy={`${id}-b-title`} describedBy={`${id}-b-line`} />
          </Row>
          {signal ? (
            <p role="note" className="border-t border-white/10 py-4 text-[14px] leading-relaxed text-white/75">
              {signal === "gpc" ? t.signalGpc : t.signalDnt}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col-reverse gap-3 border-t border-white/10 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <Link href="/privacy#cookies" onClick={onClose} className="text-[14px] text-white/70 underline decoration-white/30 underline-offset-[3px] hover:text-white hover:decoration-white">
            {t.list}
          </Link>
          <button type="button" onClick={onSave} className={`${CHOICE_BUTTON} sm:w-44`}>
            {t.save}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Cookie settings as a plain text button, for the footer, the privacy policy and /account. */
export function CookieSettingsButton({ className }: { className?: string }) {
  const t = useMessages("chrome").footer;
  return (
    <button type="button" onClick={openCookieSettings} className={className}>
      {t.cookies}
    </button>
  );
}
