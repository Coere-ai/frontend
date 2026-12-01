import Link from "@/site/i18n/link";
import { guidesIn } from "@/site/content/guides";
import { emailHref } from "@/site/content/navigation";
import { productsIn } from "@/site/content/products";
import { getMessages } from "@/site/i18n/server";
import type { Messages } from "@/site/i18n/messages/types";
import { ConsentBanner } from "@/site/consent/consent-banner";
import { CookieSettingsButton } from "@/site/consent/cookie-settings";
import { BrandLockup } from "@/site/nav/brand-lockup";
import { LINKEDIN_URL } from "@/site/content/social";
import { Container } from "@/site/ui/container";
import { LinkedInIcon } from "@/site/ui/icons/linkedin-icon";

/** The footer's columns in a language. */
function columnsIn({ chrome: { footer: t }, catalog }: Messages) {
  return [
    { title: t.products, links: [...productsIn(catalog).map((p) => ({ href: `/products/${p.slug}`, label: p.name })), { href: "/pricing", label: t.pricing }] },
    { title: t.guides, links: guidesIn(catalog).map((g) => ({ href: `/${g.slug}`, label: g.name })) },
    {
      title: t.company,
      links: [
        { href: "/about", label: t.about },
        { href: "/blog", label: t.blog },
        { href: emailHref, label: t.contact },
      ],
    },
    {
      title: t.resources,
      links: [
        { href: "/demo", label: t.demo },
        { href: "/industries", label: t.industries },
      ],
    },
  ];
}

/** The year for the copyright line, read once per render on the server. */
function currentYear(): number {
  return new Date().getFullYear();
}

/**
 * The site footer: the product, company and resource links, the copyright
 * line, the privacy policy and Cookie settings. Under a dark page (see
 * DarkPage) it turns near black with light words, so the page stays dark to
 * its end. It also mounts the cookie banner, which every public page needs
 * and which draws only on the client, so the footer stays static.
 */
export async function Footer() {
  const messages = await getMessages();
  const t = messages.chrome.footer;
  const columns = columnsIn(messages);
  return (
    <footer className="border-t border-neutral-200 bg-white dark:border-white/10 dark:bg-night">
      <Container className="grid gap-12 py-16 sm:grid-cols-2 md:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))]">
        <div>
          <BrandLockup />
          <p className="mt-4 max-w-xs text-[15px] leading-relaxed text-neutral-500 dark:text-white/55">
            {t.tagline}
          </p>
          <a
            href={LINKEDIN_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t.linkedin}
            title={t.linkedin}
            className="mt-6 inline-flex rounded-md p-1 -m-1 text-neutral-400 transition-colors hover:text-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-white/45 dark:hover:text-white/85"
          >
            <LinkedInIcon size={20} />
          </a>
        </div>
        {columns.map((column) => (
          <div key={column.title}>
            <p className="text-[13px] font-medium text-neutral-500 dark:text-white/55">{column.title}</p>
            <ul className="mt-4 space-y-2.5">
              {column.links.map((link) => (
                <li key={link.label}>
                  <Link href={link.href} className="text-[15px] text-neutral-950 hover:text-neutral-500 dark:text-white/85 dark:hover:text-white">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Container>
      <Container className="flex flex-col gap-3 border-t border-neutral-100 py-6 text-[13px] text-neutral-500 sm:flex-row dark:border-white/10 dark:text-white/55 sm:items-center sm:justify-between">
        <p>© {currentYear()} Coere AI</p>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Link href="/privacy" className="hover:text-neutral-950 dark:hover:text-white">
            {t.privacy}
          </Link>
          <CookieSettingsButton className="cursor-pointer text-left hover:text-neutral-950 dark:hover:text-white" />
        </div>
      </Container>
      <ConsentBanner />
    </footer>
  );
}
