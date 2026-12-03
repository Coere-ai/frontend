import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { INVITE_CODE } from "@/lib/growth/codes";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { CopyButton } from "@/site/growth/copy-button";
import { InviteOpen } from "@/site/growth/invite-open";
import { PriceCard } from "@/site/growth/price-card";
import { SetupSteps } from "@/site/growth/setup-steps";
import Link from "@/site/i18n/link";
import { defaultLocale, hasLocale, type Locale } from "@/site/i18n/locales";
import { getLocale, getMessages } from "@/site/i18n/server";
import { format } from "@/site/i18n/types";
import { UNDER_NAV } from "@/site/nav/nav-space";
import { buttonClass } from "@/site/ui/button";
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
 * includes, the three setup steps and Get started. It opens in the invite's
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
      <section className={`pt-[152px] pb-28 md:pt-[184px] md:pb-40 ${UNDER_NAV}`}>
        <Container>
          <div className="mx-auto max-w-[880px]">
            <p className="text-sm font-medium text-brand-300">{t.eyebrow}</p>
            <h1 className="mt-4 text-[2.5rem] leading-[1.05] font-medium tracking-[-0.045em] text-white text-balance md:text-[3.75rem]">{format(t.heading, { name: inv.name })}</h1>
            {inv.company ? <p className="mt-3 text-[17px] text-white/55">{inv.company}</p> : null}
            <p className="mt-6 max-w-[56ch] text-[19px] leading-relaxed text-white/75 text-pretty">{t.lede}</p>

            {inv.note ? (
              <div className="mt-10 max-w-[64ch] rounded-3xl border border-white/10 bg-white/[0.03] px-7 py-6">
                <p className="text-[16px] leading-relaxed whitespace-pre-line text-white/85">{inv.note}</p>
              </div>
            ) : null}

            <div className="mt-14 grid gap-6 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-10">
              <PriceCard name={t.priceName} price={t.price} perMonth={t.perMonth} length={length} />
              <section className="md:pt-2">
                <h2 className="text-[22px] font-medium tracking-[-0.02em] text-white">{t.includesTitle}</h2>
                <ul className="mt-5 space-y-4">
                  {t.includes.map((line) => (
                    <li key={line} className="border-l border-brand-400/60 pl-4 text-[16px] leading-relaxed text-white/80">
                      {line}
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <div className="mt-16">
              <SetupSteps title={t.stepsTitle} steps={t.steps} />
            </div>

            <div className="mt-10">
              <a href={start} className={buttonClass("primary", "h-14 px-8 text-[16px]")}>
                {t.getStarted}
              </a>
            </div>

            <div className="mt-14 space-y-3 text-[14px] leading-relaxed text-white/55">
              <p>{format(t.forName, { name: inv.name, date: longDate(inv.expiresAt, locale) })}</p>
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
