import { FaqSection } from "@/site/blocks/faq";
import { pageFaqsIn, type PageFaqs } from "@/site/content/faqs";
import { getLocale, getMessages } from "@/site/i18n/server";
import { faqGraph, JsonLd } from "@/site/seo/json-ld";

/**
 * A page's own questions, answer first, in the page's language, with the
 * same words as its FAQPage data, so what an answer engine quotes is what
 * the page shows.
 */
export async function PageFaq({ page }: { page: PageFaqs }) {
  const [locale, { faqs }] = await Promise.all([getLocale(), getMessages()]);
  const list = pageFaqsIn(page, faqs, locale);
  return (
    <>
      <JsonLd data={faqGraph(list)} />
      <FaqSection faqs={list} title={faqs.titles[page]} />
    </>
  );
}
