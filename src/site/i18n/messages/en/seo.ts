import { homeSeo, pricingSeo } from "@/site/content/seo";

/**
 * What each translated page says in search results and link previews: a
 * title of about 60 characters at most and a description of about 155.
 * The keywords stay in English in src/site/content/seo.ts.
 */
export const seo = {
  home: {
    title: homeSeo.title,
    description: homeSeo.description,
  },
  pricing: {
    title: pricingSeo.title,
    description: pricingSeo.description,
  },
  blog: {
    title: "Coere blog: company news and product launches",
    description: "News from the Coere team: product launches, developer updates and company news, including Coere's first check from Not Yet Ventures.",
  },
} as const;
