import { decodeEntities } from "./sanitize";

/**
 * The plain text part of an email, made from its HTML when the template has
 * none of its own: the head, styles and hidden parts go, each block ends a
 * line, a link reads "words (address)" unless the words are the address, an
 * image reads as its alt text, list items start with "* ", and runs of
 * spaces and blank lines shrink. Variables stay as they are, to be filled
 * after. Pure.
 */
export function htmlToText(html: string): string {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, "")
    // Hidden blocks, such as a preheader written into the template.
    .replace(/<(div|span|p)\b[^>]*display\s*:\s*none[^>]*>[\s\S]*?<\/\1\s*>/gi, "");

  s = s.replace(/<a\b[^>]*?href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a\s*>/gi, (_m, _q, d1, d2, d3, inner: string) => {
    const href = decodeEntities(String(d1 ?? d2 ?? d3 ?? "")).trim();
    const words = strip(inner).trim();
    if (!href || href.startsWith("#")) return words;
    const shown = href.replace(/^mailto:/i, "");
    if (!words || words === href || words === shown) return shown;
    return `${words} (${shown})`;
  });
  s = s.replace(/<img\b[^>]*?alt\s*=\s*("([^"]*)"|'([^']*)')[^>]*>/gi, (_m, _q, a1, a2) => {
    const alt = String(a1 ?? a2 ?? "").trim();
    return alt ? ` ${alt} ` : "";
  });
  s = s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n* ")
    .replace(/<\/(p|div|h[1-6]|tr|table|ul|ol|blockquote|section|article|header|footer)\s*>/gi, "\n\n")
    .replace(/<\/(td|th)\s*>/gi, " ")
    .replace(/<hr\b[^>]*>/gi, "\n\n");
  s = decodeEntities(strip(s))
    .replace(/[\u00a0\u034f\u200c\u200b]/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

const strip = (s: string) => s.replace(/<[^>]*>/g, "");
