import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { INVITE_CODE } from "@/lib/growth/codes";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { CopyButton } from "@/site/growth/copy-button";
import { InviteOpen } from "@/site/growth/invite-open";
import { invitePrice } from "@/site/growth/invite-price";
import { InviteStage } from "@/site/growth/invite-stage";
import Link from "@/site/i18n/link";
import { defaultLocale, hasLocale, type Locale } from "@/site/i18n/locales";
import { getLocale, getMessages } from "@/site/i18n/server";
import { format } from "@/site/i18n/types";
import { UNDER_NAV } from "@/site/nav/nav-space";
import { buttonClass } from "@/site/ui/button";
import { ChromeMark } from "@/site/ui/icons/chrome-mark";
import { DarkPage } from "@/site/ui/page-theme";
import { Underlined } from "@/site/ui/underlined";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { invite } = await getMessages();
  return { title: invite.metaTitle, description: invite.metaDescription, robots: { index: false, follow: false } };
}

type Status = "live" | "expired" | "revoked" | "used_up" | "unknown";

interface InviteView {
  name: string;
  note: string | null;
  lang: Locale;
  status: Status;
}

/** The invite behind a code, or unknown. A database that cannot answer reads as unknown too. */
async function readInvite(code: string): Promise<InviteView | null> {
  if (!INVITE_CODE.test(code) || !supabaseConfigured()) return null;
  try {
    const { data, error } = await supabase().rpc("growth_invite_status", { p_code: code });
    const row = !error && Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined;
    if (!row) return null;
    const lang = String(row.lang ?? "en");
    return {
      name: String(row.name ?? ""),
      note: typeof row.note === "string" && row.note ? row.note : null,
      lang: hasLocale(lang) ? lang : defaultLocale,
      status: (["live", "expired", "revoked", "used_up"].includes(String(row.status)) ? row.status : "unknown") as Status,
    };
  } catch {
    return null;
  }
}

/** The one screen every state of the page fills: under the glass navbar, as tall as the window, never taller. */
const SCREEN = `h-dvh overflow-hidden pt-[72px] ${UNDER_NAV}`;

/**
 * A personal invite to the exclusive early user program (docs/accounts.md
 * 17.2), on one screen with no scrolling: the eyebrow, "Welcome Maya!",
 * "Coere Premium is yours for free.", the price struck through to $0, and
 * the Chrome Web Store button, with the flower of letters beside them
 * (above them on a phone). The opening plays once a session
 * (invite-stage.tsx). The personal note, when there is one, is one small
 * line under the button; the code to type on another computer waits behind
 * Use a code instead. The page opens in the invite's language: the English
 * address goes to the invite's own unless ?stay=1. It shows no account
 * data, and the open is counted by script only.
 *
 * The button goes to the store through Get started (/api/growth/start,
 * which counts the press and keeps the invite) once COERE_STORE_URL is set.
 * Until then it is a button that does nothing.
 */
export default async function InvitePage({ params, searchParams }: PageProps<"/[lang]/welcome/[code]">) {
  const [{ code }, query, locale] = await Promise.all([params, searchParams, getLocale()]);
  const inv = await readInvite(code);
  if (inv && locale === defaultLocale && inv.lang !== defaultLocale && query.stay !== "1") redirect(`/${inv.lang}/welcome/${code}`);
  const { invite: t } = await getMessages();

  if (!inv || inv.status !== "live") {
    const title = !inv || inv.status === "unknown" ? t.unknownTitle : inv.status === "expired" ? t.expiredTitle : inv.status === "used_up" ? t.usedTitle : t.revokedTitle;
    const line = !inv || inv.status === "unknown" || inv.status === "expired";
    return (
      <DarkPage>
        <section data-one-screen className={`flex items-center ${SCREEN}`}>
          <div className="mx-auto w-full max-w-[1160px] px-4 sm:px-6 lg:px-8">
            <div className="max-w-[640px]">
              <p className="text-sm font-medium text-brand-300">{t.eyebrow}</p>
              <h1 className="mt-4 text-[2rem] leading-[1.1] font-medium tracking-[-0.04em] text-white text-balance md:text-[2.75rem]">{title}</h1>
              {line ? <p className="mt-5 text-[17px] leading-relaxed text-white/65">{t.endedLine}</p> : null}
              <p className="mt-10">
                <Link href="/" className="group text-[15px] font-medium text-white">
                  <Underlined>{t.learn}</Underlined>
                </Link>
              </p>
            </div>
          </div>
        </section>
      </DarkPage>
    );
  }

  const price = invitePrice(locale, t);
  const live = Boolean(process.env.COERE_STORE_URL);
  const install = (
    <>
      <ChromeMark size={22} />
      {t.install}
    </>
  );
  const installClass = buttonClass("primary", "h-14 gap-3 px-7 text-[16px]");
  const quiet = "text-[13px] leading-relaxed text-white/50";

  return (
    <DarkPage>
      <InviteOpen code={code} />
      <section data-one-screen className={SCREEN}>
        <InviteStage eyebrow={t.eyebrow} heading={format(t.heading, { name: inv.name })}>
          <p className="invite-later mt-4 text-[18px] leading-snug text-white/80 text-pretty md:mt-5 md:text-[21px]" style={{ ["--i" as string]: 0 }}>
            {t.free}
          </p>
          <p className="invite-later mt-2.5 flex items-baseline gap-3 md:mt-3" style={{ ["--i" as string]: 1 }}>
            <span className="sr-only">{price.spoken}</span>
            <del aria-hidden="true" className="text-[15px] text-white/45 decoration-white/45 decoration-1 md:text-[16px]">
              {price.was}
            </del>
            <ins aria-hidden="true" className="text-[22px] font-medium tracking-[-0.02em] text-white no-underline md:text-[26px]">
              {price.now}
            </ins>
          </p>
          <div className="invite-later invite-gate mt-5 md:mt-7" style={{ ["--i" as string]: 2 }}>
            {live ? (
              <a href={`/api/growth/start?invite=${code}`} className={installClass}>
                {install}
              </a>
            ) : (
              // No listing yet: a real button with a name, that goes nowhere.
              <button type="button" className={installClass}>
                {install}
              </button>
            )}
          </div>
          {inv.note ? (
            <p className="invite-later mt-4 line-clamp-2 max-w-[52ch] text-[14px] leading-relaxed whitespace-pre-line text-white/60" style={{ ["--i" as string]: 3 }}>
              {inv.note}
            </p>
          ) : null}
          <div className={`invite-later invite-gate mt-4 flex flex-wrap items-baseline gap-x-5 gap-y-1 md:mt-6 ${quiet}`} style={{ ["--i" as string]: 4 }}>
            <details className="group/code" data-invite-code>
              <summary className="cursor-pointer list-none underline decoration-white/25 underline-offset-[3px] hover:text-white/80 [&::-webkit-details-marker]:hidden">{t.useCode}</summary>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span>{t.otherComputer}</span>
                <code className="rounded-md border border-white/10 px-2 py-0.5 font-mono text-[12px] text-white/85">{code}</code>
                <CopyButton text={code} label={t.copy} done={t.copied} className="rounded-md font-medium text-white underline decoration-white/30 underline-offset-[3px] hover:decoration-white" />
              </p>
            </details>
            {inv.lang !== defaultLocale && locale !== defaultLocale ? (
              <a href={`/welcome/${code}?stay=1`} lang="en" className="underline decoration-white/25 underline-offset-[3px] hover:text-white/80">
                {t.readInEnglish}
              </a>
            ) : null}
          </div>
        </InviteStage>
      </section>
    </DarkPage>
  );
}
