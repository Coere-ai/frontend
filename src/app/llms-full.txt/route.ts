import { readFileSync } from "node:fs";
import { join } from "node:path";
import { siteConfig } from "@/lib/site";
import { docPages } from "@/site/content/docs";
import { homeFaqsIn, pageFaqsIn, type Faq, type PageFaqs } from "@/site/content/faqs";
import { agentMemory, guides, portable, switching } from "@/site/content/guides";
import { source } from "@/site/docs/render";
import { faqs } from "@/site/i18n/messages/en/faqs";
import type { Messages } from "@/site/i18n/messages/types";

/** Built once, at build time: it reads only files in the repository. */
export const dynamic = "force-static";

const faqBlock = (title: string, list: Faq[]) => [`## ${title}`, "", ...list.flatMap((faq) => [`### ${faq.q}`, "", faq.a, ""])].join("\n");

/** A docs page's own links ("/resources/mcp", "#get-v1changes") as full addresses, so the file reads on its own. */
const absolute = (markdown: string, slug: string) =>
  markdown
    .replace(/\]\(\/(?!\/)/g, `](${siteConfig.url}/`)
    .replace(/\]\(#/g, `](${siteConfig.url}/resources${slug === "overview" ? "" : `/${slug}`}#`);

/**
 * /llms-full.txt: everything an AI assistant or coding agent needs to answer
 * questions about Coere in one plain Markdown file. It opens with
 * /llms.txt, then the questions every page answers, word for word as the
 * pages show them, then the whole developer docs. Nothing here is new;
 * each part is the site's own words. Like llms.txt, it is a courtesy to
 * tools that read it: Google Search does not use it.
 */
export function GET() {
  const words = faqs as unknown as Messages["faqs"];
  const pages: [PageFaqs, string][] = [
    ["connect", "Coere Connect"],
    ["solutions", "Coere Solutions"],
    ["forge", "Coere Forge"],
    ["pricing", "Pricing"],
  ];
  const guideFaqs = [portable, switching, agentMemory].map((guide, i) => faqBlock(`${guides[i].name}: questions`, guide.faqs));
  const body = [
    readFileSync(join(process.cwd(), "public/llms.txt"), "utf8").trim(),
    "",
    "# What people ask about Coere",
    "",
    faqBlock("Coere", homeFaqsIn(words.home, "en")),
    ...pages.map(([page, name]) => faqBlock(name, pageFaqsIn(page, words, "en"))),
    ...guideFaqs,
    "# Coere developer docs",
    "",
    `The memory API, the MCP server and the SDKs, from ${siteConfig.url}/resources.`,
    "",
    ...docPages.map((page) => `## ${page.title}\n\nFrom ${siteConfig.url}/resources${page.slug === "overview" ? "" : `/${page.slug}`}\n\n${absolute(source(page.slug), page.slug).trim()}\n`),
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
}
