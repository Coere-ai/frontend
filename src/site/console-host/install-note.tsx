import Link from "@/site/i18n/link";

import { BrandLockup } from "@/site/nav/brand-lockup";
import { ButtonLink } from "@/site/ui/button";
import { ChromeMark } from "@/site/ui/icons/chrome-mark";
import { DarkPage } from "@/site/ui/page-theme";

/** The words for each framed page: the dashboard's, and the onboarding's at /welcome. */
const WORDS = {
  console: {
    title: "Your dashboard is in Coere",
    line: "The dashboard runs inside Coere Connect, the Chrome extension. Get Coere, or open this page in the Chrome where it is installed.",
  },
  onboarding: {
    title: "Finish setting up in Coere",
    line: "Setup goes on inside Coere Connect, the Chrome extension. Open this page in the Chrome where Coere is installed, or get Coere first.",
  },
} as const;

/**
 * What /dashboard and /welcome say when no Coere answers in this browser:
 * get it from /install (a countdown until it is in the Chrome Web Store),
 * or open the page where it is. /welcome speaks of setup, since a person
 * there never asked for a dashboard. A person here without Coere may have
 * lost the browser it was in, so the page also points to /account, which
 * signs browsers out with no Coere needed. It is dark like the rest of the
 * site.
 */
export function InstallNote({ page }: { page: "console" | "onboarding" }) {
  const words = WORDS[page];
  return (
    <main>
      <DarkPage className="flex min-h-screen flex-col px-6">
        <div className="pt-8">
          <Link href="/" aria-label="Coere home" className="inline-block">
            <BrandLockup />
          </Link>
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center pb-24">
          <h1 className="text-[28px] font-medium tracking-[-0.02em] text-neutral-950 dark:text-white">{words.title}</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-neutral-500 dark:text-white/65">{words.line}</p>
          <div className="mt-8">
            <ButtonLink href="/install">
              <ChromeMark className="h-[18px] w-[18px]" />
              Get Coere for Chrome
            </ButtonLink>
          </div>
          <p className="mt-10 text-[14px] leading-relaxed text-neutral-500 dark:text-white/65">
            Lost a browser Coere was in?{" "}
            <Link href="/account" className="text-neutral-950 underline underline-offset-4 dark:text-white dark:decoration-white/40 dark:hover:decoration-white">
              Sign it out from your account
            </Link>
            .
          </p>
        </div>
      </DarkPage>
    </main>
  );
}
