import type { Metadata } from "next";
import type { ReactNode } from "react";
import { pageMetadata } from "@/lib/seo";
import { productBySlug, productsIn, type Product } from "@/site/content/products";
import { productSeo } from "@/site/content/seo";
import { localizePath } from "@/site/i18n/locales";
import { getLocale, getMessages } from "@/site/i18n/server";
import { JsonLd, productGraph, trailGraph } from "@/site/seo/json-ld";
import { DarkPage } from "@/site/ui/page-theme";

/**
 * Each product has a page of its own design, so no two read alike:
 * Connect leads with use cases, Solutions with how a team shares memory,
 * Forge with code, and Agents with the agents themselves. Each opens on a
 * dark hero, so the whole page is dark.
 *
 * Each product has a route of its own (app/[lang]/(site)/products/<slug>),
 * which hands its page in as `children`. One route for all four would ship
 * every product's moving art to each product's page; this module imports
 * none of the four, so each route carries only its own.
 */
export async function ProductPage({ slug, children }: { slug: Product["slug"]; children: ReactNode }) {
  const [locale, { catalog }] = await Promise.all([getLocale(), getMessages()]);
  const product = productBySlug(slug, productsIn(catalog));
  if (!product) throw new Error(`no product ${slug}`);
  return (
    <>
      <JsonLd data={productGraph(product, localizePath(`/products/${product.slug}`, locale), locale)} />
      <JsonLd data={trailGraph([[product.name, `/products/${product.slug}`]], locale)} />
      <DarkPage>{children}</DarkPage>
    </>
  );
}

/** A product page's title, description and addresses, in the page's language. */
export async function productMetadata(slug: Product["slug"]): Promise<Metadata> {
  const [locale, { productPages }] = await Promise.all([getLocale(), getMessages()]);
  return pageMetadata({ ...productSeo[slug], ...productPages[slug].seo, path: `/products/${slug}`, locale, translated: true });
}
