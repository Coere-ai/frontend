/**
 * The variables a template may use, written {{name}} or {{name|fallback}}
 * (docs/admin.md, Emails). Each has a plain line for the editor's list and
 * the AI prompt, and a sample value for the preview. Pure.
 */

export interface Recipient {
  email: string;
  firstName: string | null;
  username: string | null;
}

export interface VariableValues {
  first_name: string;
  username: string;
  email: string;
  unsubscribe_url: string;
  postal_address: string;
  site_url: string;
  year: string;
}

export type VariableName = keyof VariableValues;

export const VARIABLES: readonly { name: VariableName; line: string; sample: string }[] = [
  { name: "first_name", line: "The person's first name, when Coere knows it. Write {{first_name|there}} to say Hi there when it does not.", sample: "Maya" },
  { name: "username", line: "Their Coere username, for people with an account.", sample: "maya" },
  { name: "email", line: "The address the email goes to.", sample: "maya@fernhillcreative.co" },
  { name: "unsubscribe_url", line: "Their one click unsubscribe link. Every campaign email has one; if the template has none, Coere adds a footer with it.", sample: "https://www.coere.ai/api/email/unsubscribe?t=sample" },
  { name: "postal_address", line: "Coere's postal address, from Setup. The law asks for it in every campaign email.", sample: "Coere AI. Set the postal address on the Setup tab." },
  { name: "site_url", line: "The site's address, for links to Coere.", sample: "https://www.coere.ai" },
  { name: "year", line: "This year, for the footer.", sample: String(new Date().getUTCFullYear()) },
];

export const VARIABLE_NAMES = new Set<string>(VARIABLES.map((v) => v.name));

/** The sample recipient the preview shows. */
export const SAMPLE_RECIPIENT: Recipient = { email: "maya@fernhillcreative.co", firstName: "Maya", username: "maya" };

export function sampleValues(postalAddress: string | null): VariableValues {
  const v = Object.fromEntries(VARIABLES.map((x) => [x.name, x.sample])) as unknown as VariableValues;
  if (postalAddress) v.postal_address = postalAddress;
  return v;
}

/** The first word of a display name, kept short, or null. */
export function firstNameOf(displayName: string | null | undefined): string | null {
  const word = (displayName ?? "").trim().split(/\s+/)[0] ?? "";
  const clean = word.replace(/[<>"&{}]/g, "").slice(0, 40);
  return clean.length > 0 ? clean : null;
}
