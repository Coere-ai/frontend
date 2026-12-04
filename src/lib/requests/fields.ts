/**
 * What the three public request forms share (Contact, Request access and
 * the careers application), safe for the browser: the hidden field names,
 * the answer shape, the length caps and the checks on each field. Pure, so
 * the forms, the server actions and the tests use the same rules.
 *
 * The server answers codes, never sentences, so the Contact form can say
 * each in the reader's language.
 */

/** The honeypot: a field people never see or fill. A value in it means a bot. */
export const HONEYPOT_FIELD = "website";
/** The signed time the form was opened (guard.ts), for the minimum fill time. */
export const TOKEN_FIELD = "started";

/** Why a field was refused. */
export type FieldError = "required" | "long" | "email" | "choice" | "link" | "consent" | "resume_missing" | "resume_large" | "resume_type";

/** Why the whole form was refused. */
export type FormProblem = "fast" | "stale" | "too_many" | "unavailable";

export type FormAnswer<F extends string> =
  | { status: "idle" }
  | { status: "sent" }
  | { status: "refused"; errors: Partial<Record<F, FieldError>>; problem: FormProblem | null };

export const IDLE = { status: "idle" } as const;

/** Text as typed, trimmed, with control characters gone. Line breaks stay in a block. */
export function cleanInput(raw: unknown, lines = false): string {
  if (typeof raw !== "string") return "";
  if (lines) return raw.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "").trim();
  return raw.replace(/[\u0000-\u0008\u000E-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The address in its stored form, lowercase, or null. */
export function readEmail(raw: unknown): string | null {
  const email = cleanInput(raw).toLowerCase();
  return email.length >= 3 && email.length <= 254 && EMAIL.test(email) ? email : null;
}

type Fields<F extends string> = Partial<Record<F, FieldError>>;

/** A required line of at most `max` characters. */
export function requiredText<F extends string>(errors: Fields<F>, field: F, raw: unknown, max: number, lines = false): string {
  const text = cleanInput(raw, lines);
  if (!text) errors[field] = "required";
  else if (text.length > max) errors[field] = "long";
  return text;
}

/** An optional line of at most `max` characters; null when empty. */
export function optionalText<F extends string>(errors: Fields<F>, field: F, raw: unknown, max: number, lines = false): string | null {
  const text = cleanInput(raw, lines);
  if (text.length > max) errors[field] = "long";
  return text || null;
}

/** A required email. */
export function requiredEmail<F extends string>(errors: Fields<F>, field: F, raw: unknown): string {
  const email = readEmail(raw);
  if (!email) errors[field] = cleanInput(raw) ? "email" : "required";
  return email ?? "";
}

/** An optional https or http link of at most 300 characters. */
export function optionalLink<F extends string>(errors: Fields<F>, field: F, raw: unknown): string | null {
  const text = cleanInput(raw);
  if (!text) return null;
  if (text.length > 300) {
    errors[field] = "long";
    return null;
  }
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    errors[field] = "link";
    return null;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname.includes(".") || url.username || url.password) {
    errors[field] = "link";
    return null;
  }
  return url.toString();
}
