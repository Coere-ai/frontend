import type { Locale } from "@/site/i18n/locales";

/**
 * The invite page's price line: Coere Premium's month, struck through, then
 * $0. Always US dollars, written the way each language writes them ($10,
 * 10 US$, 10 $US, US$ 10), with no cents. Pure, so the tests pin each.
 */

/** Coere Premium's monthly price in US dollars, as the owner set it for the invite page. */
export const PREMIUM_MONTH_USD = 10;

export function usd(amount: number, locale: Locale): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency: "USD", currencyDisplay: "symbol", maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(amount);
}

export interface InvitePrice {
  /** "$10 a month", struck through on the page. */
  was: string;
  /** "$0". */
  now: string;
  /** What a screen reader says in their place: "Was $10 a month, now $0." */
  spoken: string;
}

export function invitePrice(locale: Locale, t: { perMonth: string; priceSr: string }): InvitePrice {
  const was = usd(PREMIUM_MONTH_USD, locale);
  const now = usd(0, locale);
  return { was: t.perMonth.replace("{price}", was), now, spoken: t.priceSr.replace("{was}", was).replace("{now}", now) };
}
