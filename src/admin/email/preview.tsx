"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { localizeImages } from "@/lib/email/campaign/images";
import { inMode, prepareTemplate, renderFor } from "@/lib/email/campaign/render";
import { SAMPLE_RECIPIENT, sampleValues } from "@/lib/email/campaign/variables";
import { Segmented } from "@/stats/panel/ui";

/**
 * The live preview: the template as one person gets it, cleaned, with the
 * preheader and footer in and the variables filled for the sample recipient,
 * in a frame sandboxed with no scripts and no same origin, so nothing in the
 * HTML can act. Desktop or phone width, and the mail app in light or dark
 * (the frame's color-scheme sets what the email's own dark mode media query
 * sees). The bank's images load from this site, so the preview works before
 * the images are live at www.coere.ai.
 */

const WIDTHS = [
  { value: "desktop", label: "Desktop" },
  { value: "phone", label: "Phone" },
];
const MODES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const noop = () => () => {};
const useOrigin = () => useSyncExternalStore(noop, () => window.location.origin, () => "");

export function previewHtml(o: { subject: string; preheader: string; html: string; postal: string; mode?: "light" | "dark" }, origin: string): string {
  const prepared = prepareTemplate({ subject: o.subject, preheader: o.preheader, html: o.html, text: null });
  const values = { ...sampleValues(o.postal || null), first_name: SAMPLE_RECIPIENT.firstName ?? "", username: SAMPLE_RECIPIENT.username ?? "", email: SAMPLE_RECIPIENT.email };
  const html = inMode(renderFor(prepared, values).html, o.mode ?? "light");
  return origin ? localizeImages(html, origin) : html;
}

/** The width a desktop mail app gives an email, and a phone's. */
const DESKTOP = 680;
const PHONE = 375;

/** The space the frame has, so a desktop preview narrower than 680 is drawn at 680 and scaled down, as it looks, rather than squeezed into the phone layout. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function EmailPreview({ subject, preheader, html, postal, height = 720, controls = true, inbox = true }: { subject: string; preheader: string; html: string; postal: string; height?: number; controls?: boolean; inbox?: boolean }) {
  const [width, setWidth] = useState("desktop");
  const [box, room] = useWidth();
  const [mode, setMode] = useState("light");
  const origin = useOrigin();
  const doc = useMemo(() => previewHtml({ subject, preheader, html, postal, mode: mode === "dark" ? "dark" : "light" }, origin), [subject, preheader, html, postal, origin, mode]);
  const rendered = useMemo(() => renderFor(prepareTemplate({ subject, preheader, html, text: null }), { ...sampleValues(postal || null), first_name: "Maya", username: "maya", email: SAMPLE_RECIPIENT.email }), [subject, preheader, html, postal]);
  const dark = mode === "dark";
  const frameW = width === "phone" ? PHONE : DESKTOP;
  const scale = room > 0 && room < frameW ? room / frameW : 1;

  return (
    <div className="flex w-full min-w-0 flex-col gap-3">
      {controls ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented value={width} onChange={setWidth} options={WIDTHS} />
          <Segmented value={mode} onChange={setMode} options={MODES} />
        </div>
      ) : null}
      {/* The inbox line: who it is from, the subject and the preheader, as a mail app lists it. */}
      {inbox ? (
        <div className="rounded-xl border px-4 py-3" style={{ borderColor: "var(--color-border)", background: "var(--color-canvas-soft)" }}>
          <p className="truncate text-[13px] font-medium text-[color:var(--color-ink)]">{rendered.subject || "No subject yet"}</p>
          <p className="mt-0.5 truncate text-[12px] text-[color:var(--color-muted)]">{preheader || "No preheader. Mail apps show the first words of the email instead."}</p>
        </div>
      ) : null}
      <div className="overflow-hidden rounded-xl border p-3 transition-colors sm:p-5" style={{ borderColor: "var(--color-border)", background: dark ? "#05061a" : "#e9ebf5" }}>
        <div ref={box} className="flex w-full justify-center overflow-hidden">
          <div style={{ width: frameW * scale, height: height * scale }}>
            <iframe
              title="Email preview"
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={doc}
              className="block origin-top-left rounded-lg shadow-sm"
              style={{ width: frameW, height, border: 0, transform: scale < 1 ? `scale(${scale})` : undefined, colorScheme: dark ? "dark" : "light", background: dark ? "#0b0d24" : "#ffffff" }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
