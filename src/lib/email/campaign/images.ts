/**
 * The email image bank (docs/admin.md, Emails): pictures served by the site
 * from public/email at stable addresses, drawn at twice their size for sharp
 * screens and kept small (scripts/email-images/make.mjs draws them). Each
 * has the size to show it at in an email, its alt text and what it is for.
 * The editor's grid, the AI prompt and the assistant all read this list.
 * Pure and client safe.
 */

export const EMAIL_IMAGE_BASE = "https://www.coere.ai/email/";

export interface EmailImage {
  name: string;
  url: string;
  /** The size to show it at, in CSS pixels: the width and height attributes. */
  width: number;
  height: number;
  /** The file's own size, twice the above. */
  fileWidth: number;
  fileHeight: number;
  bytes: number;
  alt: string;
  use: string;
  /** The background it is drawn for, so the grid shows it on that. */
  on: "dark" | "light" | "any";
}

const image = (name: string, width: number, height: number, bytes: number, alt: string, use: string, on: EmailImage["on"]): EmailImage => ({
  name,
  url: `${EMAIL_IMAGE_BASE}${name}`,
  width,
  height,
  fileWidth: width * 2,
  fileHeight: height * 2,
  bytes,
  alt,
  use,
  on,
});

export const EMAIL_IMAGES: readonly EmailImage[] = [
  image("banner.png", 600, 200, 16_900, "Coere", "The header of any email: Cori and the Coere wordmark on Coere blue with a memory graph. Full width, at the top.", "any"),
  image("banner-premium.png", 600, 240, 25_900, "Coere Premium, early users program", "The header for early users program and Coere Premium emails. Full width, at the top.", "any"),
  image("banner-light.png", 600, 160, 13_100, "Coere", "A light header: the wordmark and Cori on pale blue, for a calm or plain email. Full width, at the top.", "any"),
  image("logo.png", 64, 64, 800, "Coere", "The Coere mark alone, on a transparent background. Small, beside a sign off or in a footer.", "any"),
  image("icon-128.png", 64, 64, 1_100, "Coere", "The app icon: the white mark on a Coere blue square. For a footer or beside a call to action.", "any"),
  image("wordmark-dark.png", 144, 36, 1_900, "Coere", "The wordmark in near black, for a white or light background. The top of a plain email.", "light"),
  image("wordmark-white.png", 144, 36, 1_900, "Coere", "The wordmark in white, for a dark or Coere blue background.", "dark"),
  image("cori.png", 160, 160, 17_200, "Cori, Coere's helper", "Cori, happy, on a transparent background. Beside a friendly line or a tip.", "any"),
  image("divider.png", 600, 16, 200, "", "A thin rule with a short Coere blue mark in the middle, between sections. Its alt text stays empty.", "light"),
];

/** An image by its file name, or null. */
export const imageByName = (name: string): EmailImage | null => EMAIL_IMAGES.find((i) => i.name === name) ?? null;

/** The tag to paste for an image: its size, alt text and the styles mail apps need. */
export function imageTag(i: EmailImage): string {
  return `<img src="${i.url}" width="${i.width}" height="${i.height}" alt="${i.alt}" style="display:block;border:0;outline:none;text-decoration:none;width:${i.width}px;max-width:100%;height:auto">`;
}

/** The address to show an image at here, so the editor works before the site with the images is live. */
export function localImageUrl(url: string, origin: string): string {
  return url.startsWith(EMAIL_IMAGE_BASE) ? `${origin.replace(/\/$/, "")}/email/${url.slice(EMAIL_IMAGE_BASE.length)}` : url;
}

/** Every bank address in an HTML string pointed at `origin`, for the preview. */
export function localizeImages(html: string, origin: string): string {
  return html.split(EMAIL_IMAGE_BASE).join(`${origin.replace(/\/$/, "")}/email/`);
}

export const formatBytes = (n: number): string => (n < 1024 ? `${n} B` : `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`);
