/**
 * What the English only request forms (Request access and the careers
 * application) say for each code the server answers. The Contact form says
 * the same in the reader's language, from the chrome messages.
 */

import type { FieldError, FormProblem } from "@/lib/requests/fields";

export const PROBLEM_WORDS: Record<FormProblem, string> = {
  fast: "That was quick. Wait a moment, then send it again.",
  stale: "This page was open a long time. Reload it and send again.",
  too_many: "Too many tries. Wait a while and try again.",
  unavailable: "We could not save that right now. Try again in a few minutes.",
};

const BY_FIELD: Record<string, Partial<Record<FieldError, string>>> = {
  name: { required: "Tell us your name.", long: "That name is too long." },
  email: { required: "Enter your email.", email: "Enter an email we can reach you at." },
  company: { long: "Keep it shorter." },
  useCase: { long: "Keep it to 1,000 characters." },
  link: { link: "Use a full address, such as https://linkedin.com/in/you.", long: "That address is too long." },
  why: { long: "Keep it to 2,000 characters." },
  consent: { consent: "Tick the box so we may keep your application." },
  role: { choice: "Reload the page and pick a role." },
  resume: {
    resume_missing: "Attach your resume.",
    resume_large: "That file is over 4 MB. Attach a smaller one.",
    resume_type: "Attach a PDF, DOC or DOCX file.",
  },
};

/** The line under a field for a code, in plain words. */
export function fieldWords(field: string, code: string | undefined): string | undefined {
  if (!code) return undefined;
  return BY_FIELD[field]?.[code as FieldError] ?? (code === "long" ? "That is too long." : "Check this field.");
}
