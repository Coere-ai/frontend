import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { INVITE_CODE } from "@/lib/growth/codes";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { CopyButton } from "@/site/growth/copy-button";
import { InviteArt } from "@/site/growth/invite-art";
import { InviteOpen } from "@/site/growth/invite-open";
import { PriceCard } from "@/site/growth/price-card";
import { SetupSteps } from "@/site/growth/setup-steps";
import Link from "@/site/i18n/link";
import { defaultLocale, hasLocale, type Locale } from "@/site/i18n/locales";
import { getLocale, getMessages } from "@/site/i18n/server";
import { format } from "@/site/i18n/types";
import { UNDER_NAV } from "@/site/nav/nav-space";
import { buttonClass } from "@/site/ui/button";
import { ArrowRightIcon } from "@/site/ui/icons/interface-icons";
import { Container } from "@/site/ui/container";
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
  company: string | null;
  grantMonths: number | null;
  grantUntil: string | null;
  lang: Locale;
  expiresAt: string;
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
      company: typeof row.company === "string" && row.company ? row.company : null,
      grantMonths: typeof row.grant_months === "number" ? row.grant_months : null,
      grantUntil: typeof row.grant_until === "string" ? row.grant_until.slice(0, 10) : null,
      lang: hasLocale(lang) ? lang : defaultLocale,
      expiresAt: String(row.expires_at ?? ""),
      status: (["live", "expired", "revoked", "used_up"].includes(String(row.status)) ? row.status : "unknown") as Status,
    };
  } catch {
    return null;
  }
}

const longDate = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso));

/**
 * A personal invite to the early users program (docs/accounts.md 17):
 * "Welcome Maya!", the note the team wrote, Coere Premium at $0, what it
 * includes, the three setup steps and Get started. Beside the welcome (above
 * it on a phone) "Welcome to Coere Premium" opens into a flower of letters,
 * "sponsored by Coere" under it (invite-art.tsx); the words are said in text
 * for screen readers. It opens in the invite's
 * language: the English address goes to the invite's own unless ?stay=1.
 * The page shows no account data, and the open is counted by script only.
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
        <section className={`pt-[168px] pb-32 md:pt-[200px] md:pb-44 ${UNDER_NAV}`}>
          <Container>
            <div className="mx-auto max-w-[640px]">
              <p className="text-sm font-medium text-brand-300">{t.eyebrow}</p>
              <h1 className="mt-4 text-[2rem] leading-[1.1] font-medium tracking-[-0.04em] text-white text-balance md:text-[2.75rem]">{title}</h1>
              {line ? <p className="mt-5 text-[17px] leading-relaxed text-white/65">{t.endedLine}</p> : null}
              <p className="mt-10">
                <Link href="/" className="group text-[15px] font-medium text-white">
                  <Underlined>{t.learn}</Underlined>
                </Link>
              </p>
            </div>
          </Container>
        </section>
      </DarkPage>
    );
  }

  const length = inv.grantMonths
    ? inv.grantMonths === 1
      ? t.oneMonth
      : format(t.months, { months: inv.grantMonths })
    : inv.grantUntil
      ? format(t.until, { date: longDate(inv.grantUntil, locale) })
      : t.forever;
  const start = `/api/growth/start?invite=${code}`;

  return (
    <DarkPage>
      <InviteOpen code={code} />
      <section className={`pt-[88px] pb-28 md:pt-[136px] md:pb-40 ${UNDER_NAV}`}>
        <Container>
          <div className="mx-auto max-w-[1160px]">
            <div className="grid items-center lg:grid-cols-[minmax(0,1fr)_minmax(0,600px)] lg:gap-x-10">
              <InviteArt className="-mx-6 md:mx-0 lg:order-2" frameClassName="h-[184px] md:h-[440px] lg:h-[540px]" />
              <div className="mt-8 md:mt-12 lg:order-1 lg:mt-0">
                <p className="text-sm font-medium text-brand-300">{t.eyebrow}</p>
                <h1 className="mt-4 text-[2.75rem] leading-[1.02] font-medium tracking-[-0.05em] text-white text-balance md:text-[4.5rem]">{format(t.heading, { name: inv.name })}</h1>
                {inv.company ? <p className="mt-4 text-[17px] text-white/55">{inv.company}</p> : null}
                <p className="mt-6 max-w-[46ch] text-[19px] leading-relaxed text-white/75 text-pretty md:text-[20px]">{t.lede}</p>
                {inv.note ? (
                  <blockquote className="mt-10 max-w-[52ch] border-l border-brand-400 pl-6">
                    <p className="text-[17px] leading-relaxed whitespace-pre-line text-white/85">{inv.note}</p>
                  </blockquote>
                ) : null}
              </div>
            </div>

            <div className="mt-16 grid gap-10 md:mt-24 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-14">
              <PriceCard name={t.priceName} price={t.price} perMonth={t.perMonth} length={length} />
              <section className="md:pt-1">
                <h2 className="text-[22px] font-medium tracking-[-0.02em] text-white md:text-[26px]">{t.includesTitle}</h2>
                <ul className="mt-6 divide-y divide-white/[0.08] border-y border-white/[0.08]">
                  {t.includes.map((line) => (
                    <li key={line} className="flex gap-4 py-4 text-[16px] leading-relaxed text-white/80">
                      <span aria-hidden="true" className="mt-[0.62em] size-1.5 shrink-0 bg-brand-400" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <div className="mt-20 md:mt-28">
              <SetupSteps title={t.stepsTitle} steps={t.steps} />
            </div>

            <div className="mt-10 flex flex-col items-start gap-5 md:flex-row md:items-center md:gap-8">
              <a href={start} className={buttonClass("primary", "group h-14 gap-2.5 px-8 text-[16px]")}>
                {t.getStarted}
                <ArrowRightIcon size={18} className="transition-transform group-hover:translate-x-0.5" />
              </a>
              <p className="text-[14px] leading-relaxed text-white/55">{format(t.forName, { name: inv.name, date: longDate(inv.expiresAt, locale) })}</p>
            </div>

            <div className="mt-14 space-y-3 border-t border-white/[0.08] pt-8 text-[14px] leading-relaxed text-white/55">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-2" data-invite-code>
                <span>{t.otherComputer}</span>
                <code className="rounded-lg border border-white/10 px-2.5 py-1 font-mono text-[13px] text-white/85">{code}</code>
                <CopyButton text={code} label={t.copy} done={t.copied} className="rounded-md text-[14px] font-medium text-white underline decoration-white/30 underline-offset-[3px] hover:decoration-white" />
              </p>
              {inv.lang !== defaultLocale && locale !== defaultLocale ? (
                <p>
                  <a href={`/welcome/${code}?stay=1`} lang="en" className="text-white/70 underline decoration-white/25 underline-offset-[3px] hover:text-white">
                    {t.readInEnglish}
                  </a>
                </p>
              ) : null}
            </div>
          </div>
        </Container>
      </section>
    </DarkPage>
  );
}
