import { founders, siteConfig, type TeamMember } from "@/lib/site";
import type { Faq } from "@/site/content/faqs";
import type { Product } from "@/site/content/products";
import { localizePath, locales, type Locale } from "@/site/i18n/locales";

/**
 * Structured data, so search engines and AI crawlers know who Coere is and
 * what it makes. The WebSite tells Google the site's name for results
 * ("Coere", also known as "Coere AI"); the Organization carries the same
 * names, the logo, the people, the profiles that speak for it and who backs
 * it, and says plainly that Coere is not Cohere. Both are on every page of
 * the site (the site layout writes them), so every other block here can
 * point at them by @id and the reference always resolves on the page.
 */

const home = `${siteConfig.url}/`;
const organizationId = `${home}#organization`;
const websiteId = `${home}#website`;

const person = (member: TeamMember) => ({
  "@type": "Person",
  name: member.name,
  jobTitle: member.role,
  affiliation: { "@type": "CollegeOrUniversity", name: "University of California, Berkeley" },
  worksFor: { "@id": organizationId },
});

export const siteGraph = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": websiteId,
      url: home,
      name: siteConfig.name,
      alternateName: [siteConfig.legalName, siteConfig.domain],
      description: siteConfig.description,
      inLanguage: [...locales],
      publisher: { "@id": organizationId },
    },
    {
      "@type": "Organization",
      "@id": organizationId,
      url: home,
      name: siteConfig.name,
      alternateName: [siteConfig.legalName, siteConfig.domain],
      legalName: siteConfig.legalName,
      description: siteConfig.summary,
      disambiguatingDescription: siteConfig.notCohere,
      slogan: siteConfig.tagline,
      knowsAbout: ["Portable AI memory", "AI memory layer", "Cross-AI memory", "AI agent memory", "Team AI memory", "MCP memory server", "Personal knowledge graph", "Model Context Protocol"],
      email: siteConfig.email,
      logo: { "@type": "ImageObject", url: `${siteConfig.url}/coere-logo.png`, width: 1024, height: 1024 },
      image: `${siteConfig.url}/opengraph-image`,
      sameAs: siteConfig.profiles,
      founder: founders.map(person),
      funder: { "@type": "Organization", name: siteConfig.backer.name, url: siteConfig.backer.url },
    },
  ],
};

/** What kind of software each product is, in schema.org's words. */
const KIND: Record<Product["slug"], { category: string; system: string }> = {
  connect: { category: "BrowserApplication", system: "Chrome" },
  solutions: { category: "BusinessApplication", system: "Chrome" },
  forge: { category: "DeveloperApplication", system: "Any" },
  agents: { category: "BrowserApplication", system: "Chrome" },
};

/**
 * The plans with a price the pricing page states. Connect is free for one
 * person; the team and developer plans name no price, so they carry no offer.
 */
const OFFERS: Partial<Record<Product["slug"], { price: string }>> = {
  connect: { price: "0" },
};

/** One product as a SoftwareApplication, made by Coere, in the page's language. */
export function productGraph(product: Product, path = `/products/${product.slug}`, locale: Locale = "en") {
  const offer = OFFERS[product.slug];
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": `${siteConfig.url}${path}#software`,
    name: product.name,
    url: `${siteConfig.url}${path}`,
    description: product.description,
    applicationCategory: KIND[product.slug].category,
    operatingSystem: KIND[product.slug].system,
    image: `${siteConfig.url}${product.image}`,
    inLanguage: locale,
    publisher: { "@id": organizationId },
    ...(offer ? { offers: { "@type": "Offer", price: offer.price, priceCurrency: "USD", url: `${siteConfig.url}/pricing` } } : {}),
  };
}

/** One step of a page's trail: its name, and its address from the site root (already in the page's language). */
export type Crumb = { name: string; path: string };

/**
 * Where a page sits on the site, as BreadcrumbList: Coere's home first, then
 * each step down to the page itself. Search results may show the trail in
 * place of the bare address.
 */
export function breadcrumbGraph(crumbs: Crumb[], homePath = "/") {
  return { "@context": "https://schema.org", ...breadcrumbList(crumbs, homePath) };
}

/** The BreadcrumbList itself, for a page that writes it into a @graph of its own. */
function breadcrumbList(crumbs: Crumb[], homePath = "/") {
  const trail = [{ name: siteConfig.name, path: homePath }, ...crumbs];
  return {
    "@type": "BreadcrumbList",
    itemListElement: trail.map((crumb, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: crumb.name,
      item: crumb.path === "/" ? home : `${siteConfig.url}${crumb.path}`,
    })),
  };
}

/**
 * The trail from names and site paths: each path in the page's language, with
 * Coere's home in that language first. A page whose words are still English
 * everywhere passes "en", so its trail matches its canonical address.
 */
export function trailGraph(steps: [name: string, path: string][], locale: Locale = "en") {
  return breadcrumbGraph(
    steps.map(([name, path]) => ({ name, path: localizePath(path, locale) })),
    localizePath("/", locale),
  );
}

/** The About page: about Coere, the organization the site layout describes. */
export function aboutGraph(path: string, name: string, description: string, locale: Locale) {
  return {
    "@context": "https://schema.org",
    "@type": "AboutPage",
    "@id": `${siteConfig.url}${path}#webpage`,
    url: `${siteConfig.url}${path}`,
    name,
    description,
    inLanguage: locale,
    isPartOf: { "@id": websiteId },
    about: { "@id": organizationId },
    mainEntity: { "@id": organizationId },
  };
}

/** A page's visible questions and answers as FAQPage, word for word. Use it only where FaqSection shows the same list. */
export function faqGraph(faqs: Faq[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.q,
      acceptedAnswer: { "@type": "Answer", text: faq.a },
    })),
  };
}

/**
 * A guide page: what it is about, tied to Coere's site and organization so
 * an answer engine knows whose words they are, with its FAQ and its trail
 * beside it. `name` is the guide's short name, as the trail shows it.
 */
export function guideGraph({ path, title, name, description, about, faqs }: { path: string; title: string; name: string; description: string; about: string[]; faqs: Faq[] }) {
  const url = `${siteConfig.url}${path}`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#webpage`,
        url,
        name: title,
        description,
        inLanguage: "en",
        isPartOf: { "@id": websiteId },
        publisher: { "@id": organizationId },
        about: about.map((name) => ({ "@type": "Thing", name })),
        mentions: { "@id": organizationId },
      },
      { ...faqGraph(faqs), "@context": undefined, "@id": `${url}#faq` },
      { ...breadcrumbList([{ name, path }]), "@id": `${url}#breadcrumb` },
    ],
  };
}

/** Writes structured data into the page. It is our own static data, and "<" is escaped so the script can never close early. */
export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
