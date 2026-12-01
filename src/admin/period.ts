/**
 * The words the panel uses for periods: the page title's month and the
 * month a figure is compared with. UTC, as the database keys its days, so
 * the server and the page agree. Pure, so the tests pin them.
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The current UTC month as the title shows it: { month: "December", year: "2026" }. */
export function monthParts(now: number = Date.now()): { month: string; year: string } {
  const d = new Date(now);
  return { month: MONTHS[d.getUTCMonth()]!, year: String(d.getUTCFullYear()) };
}

/** The name of the UTC month before `now`'s: "November" in December, "December" in January. */
export function lastMonthName(now: number = Date.now()): string {
  const d = new Date(now);
  return MONTHS[(d.getUTCMonth() + 11) % 12]!;
}
