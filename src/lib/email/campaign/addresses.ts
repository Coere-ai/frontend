import { EMAIL_IMAGE_BASE, EMAIL_IMAGES } from "./images";
import { decodeEntities } from "./sanitize";

/**
 * Every address an email's HTML points at (docs/admin.md, Emails): the
 * links a reader can press, and the images a mail app loads, from img,
 * background attributes and CSS url(). The assistant's draft card lists
 * their hosts, and an assistant drafted template may load images only from
 * the email image bank. Read from HTML the sanitizer has cleaned, so each
 * attribute is written name="value". Pure and client safe.
 */

export interface EmailAddresses {
  links: string[];
  images: string[];
}

/** Coere's own host, which {{site_url}} and {{unsubscribe_url}} stand for. */
export const OWN_HOST = new URL(EMAIL_IMAGE_BASE).host;

const LINK_ATTRS = new Set(["href"]);
const IMAGE_ATTRS = new Set(["src", "background", "poster", "lowsrc", "dynsrc"]);

export function addressesIn(cleanHtml: string): EmailAddresses {
  const links: string[] = [];
  const images: string[] = [];
  for (const tag of cleanHtml.matchAll(/<([a-zA-Z][a-zA-Z0-9:-]*)\b([^>]*)>/g)) {
    for (const a of (tag[2] ?? "").matchAll(/([a-zA-Z:-]+)="([^"]*)"/g)) {
      const name = a[1]!.toLowerCase();
      const value = decodeEntities(a[2] ?? "").trim();
      if (!value || value.startsWith("#")) continue;
      if (LINK_ATTRS.has(name)) links.push(value);
      else if (IMAGE_ATTRS.has(name)) images.push(value);
    }
  }
  for (const m of decodeEntities(cleanHtml).matchAll(/url\s*\(\s*(['"]?)([^'")]*)\1\s*\)/gi)) {
    const value = (m[2] ?? "").trim();
    if (value) images.push(value);
  }
  return { links, images };
}

/** The host an address names: Coere's own for the two site variables, "email addresses" for mailto, else its host, or null. */
export function hostOf(address: string): string | null {
  if (/^\{\{\s*(unsubscribe_url|site_url)\b/i.test(address)) return OWN_HOST;
  if (/^mailto:/i.test(address)) return "email addresses";
  if (/^tel:/i.test(address)) return "phone numbers";
  try {
    const u = new URL(address);
    return u.protocol === "http:" || u.protocol === "https:" ? u.host.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Each host once, in order. */
export function hostsOf(addresses: readonly string[]): string[] {
  return [...new Set(addresses.map((a) => hostOf(a) ?? "an address Coere cannot read"))].sort();
}

const BANK = new Set(EMAIL_IMAGES.map((i) => i.url));

/** The image addresses that are not one of the bank's own pictures, each once. */
export function offBankImages(images: readonly string[]): string[] {
  return [...new Set(images.filter((src) => !BANK.has(src)))];
}
