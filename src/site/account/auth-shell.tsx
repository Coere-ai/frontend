import Image from "next/image";
import type { ReactNode } from "react";

import { backgrounds } from "@/site/content/backgrounds";
import { UNDER_NAV } from "@/site/nav/nav-space";
import { DarkPage } from "@/site/ui/page-theme";
import { SizedPhoto } from "@/site/ui/sized-photo";

/** Cori, happy and still, in the brand blue (scripts/agents/build-cori.mts). */
const CORI = "/preview/images/agents/cori-general.svg";

/**
 * The frame of the sign in, sign up, sign out and connect pages, in the
 * dark page theme like the rest of the site. On a wide screen it is two
 * halves under the navbar: Coere's brand on a blue background, and the
 * page's one task on the near black. On a phone the brand is a short band
 * above the form. With no `title`, the children draw their own heading
 * with `authTitleClass` and `authLedeClass`, for a page whose heading
 * changes as it works (/connect).
 */
export function AuthShell({ eyebrow, title, lede, children }: { eyebrow: string; title?: string; lede?: ReactNode; children: ReactNode }) {
  return (
    <DarkPage>
      {/* Runs up under the floating glass navbar, as the home hero does, so the brand image starts at the very top. */}
      <section className={`grid lg:min-h-dvh lg:grid-cols-2 ${UNDER_NAV}`}>
        <BrandPanel />
        <div className="flex items-center justify-center px-4 pt-10 pb-20 sm:px-6 lg:px-12 lg:pt-[152px] lg:pb-20">
          <div className="w-full max-w-[440px]">
            <p className="text-sm font-medium text-brand-600 dark:text-brand-300">{eyebrow}</p>
            {title === undefined ? (
              children
            ) : (
              <>
                <h1 className={authTitleClass}>{title}</h1>
                {lede ? <p className={authLedeClass}>{lede}</p> : null}
                <div className="mt-8">{children}</div>
              </>
            )}
          </div>
        </div>
      </section>
    </DarkPage>
  );
}

/**
 * The line that says what Coere is, and Cori, on the blue image. The
 * navbar above already shows the logo, so the panel shows no second one.
 * On a wide screen the words and Cori sit at the bottom of the first
 * screen however tall the form beside them is, so Cori is never cut off.
 */
function BrandPanel() {
  return (
    <div className="relative isolate overflow-hidden bg-brand-900 text-white">
      <SizedPhoto src={backgrounds.prism.src} alt="" fill loading="eager" fetchPriority="high" sizes="(min-width: 1024px) 50vw, 100vw" className="-z-20 object-cover" />
      {/* Deepens the top and bottom, so the white words hold on the bright parts. */}
      <div className="absolute inset-0 -z-10 bg-linear-to-b from-brand-950/45 via-brand-950/5 to-brand-950/50" />

      {/* A phone: one short band, starting under the navbar. */}
      <div className="flex items-center justify-between gap-4 px-4 pt-[88px] pb-5 sm:px-6 lg:hidden">
        <p className="max-w-[12ch] text-[26px] leading-[1.05] font-medium tracking-[-0.04em] text-balance">One memory for every AI.</p>
        <Image src={CORI} alt="Cori, Coere's helper" width={256} height={256} unoptimized className="h-[88px] w-[88px] shrink-0 drop-shadow-[0_10px_18px_rgba(5,9,23,0.35)]" />
      </div>

      {/* A wide screen: the full height panel, its words and Cori at the bottom of the first screen. */}
      <div className="hidden h-full lg:block">
        <div className="flex h-dvh flex-col items-start justify-end p-12 pt-[120px] xl:p-16 xl:pt-[120px]">
          <div className="relative">
            <p className="absolute -top-2 left-[150px] rounded-2xl rounded-bl-md bg-white px-4 py-2.5 text-[15px] font-medium whitespace-nowrap text-neutral-950 shadow-[0_12px_30px_-12px_rgba(5,9,23,0.5)]">
              Hi, I&apos;m Cori.
            </p>
            <Image src={CORI} alt="" width={256} height={256} unoptimized className="h-[168px] w-[168px] drop-shadow-[0_18px_30px_rgba(5,9,23,0.4)] xl:h-[188px] xl:w-[188px]" />
          </div>
          <p className="mt-10 max-w-[12ch] text-5xl leading-[1.02] font-medium tracking-[-0.045em] text-balance xl:text-6xl">One memory for every AI.</p>
          <p className="mt-5 max-w-[38ch] text-[17px] leading-relaxed text-white/80 text-pretty">
            Your chats from ChatGPT, Claude, Gemini and more, kept in one memory you own.
          </p>
        </div>
      </div>
    </div>
  );
}

/** The page's one heading under the eyebrow. */
export const authTitleClass = "mt-3 text-[2rem] leading-[1.1] font-medium tracking-[-0.04em] text-neutral-950 text-balance dark:text-white md:text-[2.5rem]";

/** The line under the heading. */
export const authLedeClass = "mt-4 text-[17px] leading-relaxed text-neutral-500 text-pretty dark:text-white/65";

/** The card a form sits in, alone on the page's side: dark glass on the near black. */
export const authCardClass =
  "rounded-3xl border border-neutral-200 bg-white p-6 shadow-[0_1px_2px_rgba(8,14,36,0.04),0_16px_40px_-24px_rgba(8,14,36,0.18)] sm:p-8 dark:border-white/10 dark:bg-white/[0.045] dark:shadow-none";

/** The quiet button under a form's main one, for the other ways through it. */
export const textButtonClass =
  "group rounded-md text-[14px] text-neutral-500 transition-colors hover:text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-950 dark:text-white/65 dark:hover:text-white dark:focus-visible:outline-white";

/**
 * The line a form shows its error or notice in, read out as it changes. It
 * closes up while empty, taking back the card's gap above it, and stays in
 * the page so screen readers keep listening to it.
 */
export function FormStatus({ error, notice }: { error: string | null; notice?: string | null }) {
  return (
    <p role="status" aria-live="polite" className={`min-h-5 text-[13px] empty:-mt-6 empty:min-h-0 ${error ? "text-red-600 dark:text-red-400" : "text-neutral-500 dark:text-white/60"}`}>
      {error ?? notice ?? ""}
    </p>
  );
}
