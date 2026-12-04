import { sanitizeEmailHtml } from "./sanitize";
import { htmlToText } from "./plain-text";
import { VARIABLE_NAMES, type VariableValues } from "./variables";

/**
 * Turns a template into one person's email (docs/admin.md, Emails): fills
 * the {{variables}}, escaped for HTML in the HTML part and plain in the text
 * part, puts the preheader first in the body (hidden), and makes sure the
 * unsubscribe link and the postal address are in it: a template that has
 * no {{unsubscribe_url}} gets Coere's footer. Pure.
 */

export interface TemplateParts {
  subject: string;
  preheader: string | null;
  html: string;
  /** Null or blank: made from the HTML. */
  text: string | null;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const VAR = /\{\{\s*([a-zA-Z_]+)\s*(?:\|([^}]*))?\}\}/g;

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The variable names a text uses that Coere does not know, each once. */
export function unknownVariables(...texts: (string | null | undefined)[]): string[] {
  const out = new Set<string>();
  for (const t of texts) for (const m of (t ?? "").matchAll(VAR)) if (!VARIABLE_NAMES.has(m[1]!.toLowerCase())) out.add(m[1]!);
  return [...out];
}

/** True when the HTML has the unsubscribe link of its own. */
export const hasUnsubscribe = (html: string): boolean => /\{\{\s*unsubscribe_url\s*(\|[^}]*)?\}\}/i.test(html);

/** Fills the variables. `html` escapes each value; an unknown variable is left out. An empty value takes the fallback. */
export function fillVariables(text: string, values: VariableValues, html: boolean): string {
  return text.replace(VAR, (_, rawName: string, fallback: string | undefined) => {
    const name = rawName.toLowerCase() as keyof VariableValues;
    const value = VARIABLE_NAMES.has(name) ? (values[name] ?? "").trim() : "";
    const out = value || (fallback ?? "").trim();
    return html ? escHtml(out) : out;
  });
}

/** Coere's footer, for a template without its own unsubscribe link. Variables still in it, filled after. */
export const FOOTER_HTML = [
  '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">',
  '<tr><td align="center" style="padding:24px 24px 32px;font-family:Geist,-apple-system,BlinkMacSystemFont,\'Segoe UI\',Helvetica,Arial,sans-serif;font-size:12px;line-height:1.6;color:#6b6f8a">',
  "You get this email because you are on a Coere list. ",
  '<a href="{{unsubscribe_url}}" style="color:#5267f7;text-decoration:underline">Unsubscribe</a>.<br />',
  "{{postal_address}}",
  "</td></tr></table>",
].join("");

export const FOOTER_TEXT = "You get this email because you are on a Coere list. Unsubscribe: {{unsubscribe_url}}\n{{postal_address}}";

/** The hidden preheader: the line mail apps show beside the subject. Padded so the body's first words do not follow it. */
export function preheaderHtml(preheader: string): string {
  const pad = "&#847;&zwnj;&nbsp;".repeat(60);
  return `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:transparent;opacity:0">${escHtml(preheader)}${pad}</div>`;
}

/** Puts `insert` right after <body ...>, or first when there is no body tag. */
function afterBodyOpen(html: string, insert: string): string {
  const m = /<body\b[^>]*>/i.exec(html);
  return m ? html.slice(0, m.index + m[0].length) + insert + html.slice(m.index + m[0].length) : insert + html;
}

/** Puts `insert` right before </body>, or last. */
function beforeBodyClose(html: string, insert: string): string {
  const at = html.search(/<\/body\s*>/i);
  return at < 0 ? html + insert : html.slice(0, at) + insert + html.slice(at);
}

/** The template made whole, before any person's values: cleaned, with the preheader and, if needed, the footer. */
export function prepareTemplate(t: TemplateParts): TemplateParts {
  let html = sanitizeEmailHtml(t.html).html;
  if (t.preheader?.trim()) html = afterBodyOpen(html, preheaderHtml(t.preheader.trim()));
  if (!hasUnsubscribe(html)) html = beforeBodyClose(html, FOOTER_HTML);
  const ownText = t.text?.trim() ? t.text.trim() : null;
  let text = ownText ?? htmlToText(sanitizeEmailHtml(t.html).html);
  if (!/\{\{\s*unsubscribe_url/i.test(text)) text = `${text}\n\n${FOOTER_TEXT}`;
  return { subject: t.subject, preheader: t.preheader, html, text };
}

/** One person's email from a prepared template. */
export function renderFor(prepared: TemplateParts, values: VariableValues): RenderedEmail {
  return {
    subject: fillVariables(prepared.subject, values, false).replace(/[\r\n]+/g, " ").trim().slice(0, 200),
    html: fillVariables(prepared.html, values, true),
    text: fillVariables(prepared.text ?? "", values, false),
  };
}

/** The site wide variables a campaign's copy is filled with when its send starts, so every batch of it is the same bytes. */
export const GLOBAL_VARIABLES = ["postal_address", "site_url", "year"] as const;

/** Fills only the site wide variables, leaving each person's for later. */
export function fillGlobals(t: TemplateParts, globals: Pick<VariableValues, (typeof GLOBAL_VARIABLES)[number]>): TemplateParts {
  const only = (text: string, html: boolean) =>
    text.replace(VAR, (whole, rawName: string, fallback: string | undefined) => {
      const name = rawName.toLowerCase();
      if (!(GLOBAL_VARIABLES as readonly string[]).includes(name)) return whole;
      const out = (globals[name as keyof typeof globals] ?? "").trim() || (fallback ?? "").trim();
      return html ? escHtml(out) : out;
    });
  return { subject: only(t.subject, false), preheader: t.preheader, html: only(t.html, true), text: t.text === null ? null : only(t.text, false) };
}

/**
 * The email as a mail app in light or dark mode draws it. The frame cannot
 * be trusted to pass its own color-scheme on to the email's media queries
 * (a browser in dark mode tells the frame dark either way), so the email's
 * own `prefers-color-scheme` rules are switched on or off in the copy shown.
 */
export function inMode(html: string, mode: "light" | "dark"): string {
  return html.replace(/@media\s*\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/gi, (_, want: string) => (want.toLowerCase() === mode ? "@media all" : "@media not all"));
}
