"use client";

import { useCallback, useId, useState } from "react";
import { createPortal } from "react-dom";

import { framed } from "@/lib/analytics/beacon/transport";
import { useMessages } from "@/site/i18n/client";

import { CHOICE_BUTTON, CookieSettingsDialog, type Draft } from "./cookie-settings";
import { saveConsent, useConsent, useOpenCookieSettings } from "./use-consent";

const OFF: Draft = { analytics: false, booking: false };
const ROOT_ID = "coere-consent";

/** The pop ups' dark glass, fixed to the foot of the screen, so it shifts nothing on the page. */
const CARD =
  "fixed inset-x-4 bottom-4 z-[60] rounded-[22px] border border-white/10 bg-[#0f0e18]/92 p-5 text-white shadow-[0_40px_120px_-30px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-2xl sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[460px]";

/**
 * The banner's place: first in the body, so a keyboard reaches it before the
 * page. Made once, on the client, the first time the banner draws.
 */
function bannerRoot(): HTMLElement {
  let root = document.getElementById(ROOT_ID);
  if (!root) {
    root = document.createElement("div");
    root.id = ROOT_ID;
    document.body.prepend(root);
  }
  return root;
}

/**
 * The cookie banner and the cookie settings, mounted once from the footer.
 *
 * On a first visit the banner offers Accept all, Reject all and Choose, the
 * same size and look, so saying no is as easy as saying yes. Closing the page
 * or ignoring the banner is not a choice: nothing optional runs, and the
 * banner shows again on the next page. With Global Privacy Control or Do Not
 * Track there is no banner, as the browser has already said no.
 *
 * It draws only after hydration (useConsent reads null on the server), so
 * public pages stay static and the fixed banner shifts nothing. After Accept,
 * site statistics start with the next page view. A framed page shows no
 * banner.
 */
export function ConsentBanner() {
  const t = useMessages("chrome").consent;
  const consent = useConsent();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(OFF);
  const [opener, setOpener] = useState<HTMLElement | null>(null);

  const openSettings = useCallback(() => {
    const active = document.activeElement;
    setOpener(active instanceof HTMLElement ? active : null);
    // The stored choice when there is one; every optional switch off when there is not.
    setDraft(consent?.choice && !consent.signal ? { analytics: consent.choice.analytics, booking: consent.choice.booking } : OFF);
    setOpen(true);
  }, [consent]);
  useOpenCookieSettings(openSettings);

  const close = useCallback(() => setOpen(false), []);
  const save = () => {
    saveConsent(consent?.signal ? OFF : draft);
    setOpen(false);
  };
  const choose = (event: React.MouseEvent<HTMLButtonElement>) => {
    setOpener(event.currentTarget);
    setDraft(OFF);
    setOpen(true);
  };

  // Not inside a frame: the statistics dashboard frames live pages for its
  // section previews, where a banner would cover the preview and could not
  // be pressed. Read only after hydration, as consent is null before.
  const showBanner = consent !== null && !consent.decided && !open && !framed();

  return (
    <>
      {showBanner
        ? createPortal(
            <section
              aria-labelledby={titleId}
              className={CARD}
            >
              <h2 id={titleId} className="text-[17px] font-semibold tracking-[-0.02em]">
                {t.title}
              </h2>
              <p className="mt-2 text-[14px] leading-relaxed text-white/70">{t.line}</p>
              <div className="mt-4 grid grid-cols-3 gap-2">
                <button type="button" className={CHOICE_BUTTON} onClick={() => saveConsent({ analytics: true, booking: true })}>
                  {t.acceptAll}
                </button>
                <button type="button" className={CHOICE_BUTTON} onClick={() => saveConsent(OFF)}>
                  {t.rejectAll}
                </button>
                <button type="button" className={CHOICE_BUTTON} onClick={choose}>
                  {t.choose}
                </button>
              </div>
            </section>,
            bannerRoot(),
          )
        : null}
      <CookieSettingsDialog open={open} consent={consent} draft={draft} onDraft={setDraft} onSave={save} onClose={close} opener={opener} />
    </>
  );
}
