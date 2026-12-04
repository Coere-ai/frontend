import type { Metadata } from "next";

import { pageMetadata } from "@/lib/seo";
import { siteConfig } from "@/lib/site";
import { ContactForm } from "@/site/contact/contact-form";
import { getLocale, getMessages } from "@/site/i18n/server";
import { UNDER_NAV } from "@/site/nav/nav-space";
import { Container } from "@/site/ui/container";
import { DarkPage } from "@/site/ui/page-theme";

export async function generateMetadata(): Promise<Metadata> {
  const [locale, { chrome }] = await Promise.all([getLocale(), getMessages()]);
  return pageMetadata({ title: chrome.contact.title, description: chrome.contact.line, path: "/contact", locale, translated: true });
}

/**
 * The Contact page: the same form as the contact pop up, on a page of its
 * own, for the footer's Contact and for anyone who opens it in a new tab.
 * Each message reaches the admin panel's Inbox (docs/admin.md, Requests).
 */
export default async function ContactPage() {
  const { chrome } = await getMessages();
  const c = chrome.contact;
  return (
    <DarkPage>
      <section className={`relative isolate pt-[136px] pb-28 md:pt-[168px] ${UNDER_NAV}`}>
        <Container className="grid gap-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-20">
          <div>
            <h1 className="text-4xl font-semibold tracking-[-0.05em] text-balance text-white md:text-6xl md:leading-[1.02]">{c.title}</h1>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-white/65">{c.line}</p>
            <p className="mt-10 text-[15px] text-white/55">{c.orEmail}</p>
            <a href={`mailto:${siteConfig.email}`} className="mt-1 inline-block text-[17px] font-medium break-all text-white underline decoration-white/30 underline-offset-[5px] hover:decoration-white">
              {siteConfig.email}
            </a>
          </div>
          <div className="rounded-3xl border border-white/10 bg-white/[0.045] p-6 md:p-8">
            <ContactForm idPrefix="page-" />
          </div>
        </Container>
      </section>
    </DarkPage>
  );
}
