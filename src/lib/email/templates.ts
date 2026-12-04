import { CODE_MINUTES, type CodePurpose } from "@/lib/auth/code";

/**
 * Every email Coere sends: short, plain, in the site's words. Each has a
 * plain text body and a small HTML body drawn like the site (black text on
 * white, one system font, the code large in a mono face). The only value put
 * into a body is a 6 digit code, so there is nothing a person typed to
 * escape.
 */

export interface EmailMessage {
  subject: string;
  text: string;
  html: string;
}

export type EmailKind =
  | "sign_up_code"
  | "sign_in_code"
  | "reset_code"
  | "add_email_code"
  | "already_registered"
  | "admin_check"
  // The request forms' classic emails (classic.ts, migration 20261211000000_admin_round section R).
  | "access_received"
  | "access_approved"
  | "access_declined"
  | "application_received"
  | "admin_notice"
  // A campaign's check copy to the admin (src/lib/email/campaign, section A).
  | "campaign_check";

export const EMAIL_KIND_FOR: Record<CodePurpose, EmailKind> = {
  sign_up: "sign_up_code",
  sign_in: "sign_in_code",
  reset: "reset_code",
  add_email: "add_email_code",
};

const WHY: Record<CodePurpose, string> = {
  sign_up: "Use this code to finish making your Coere account.",
  sign_in: "Use this code to sign in to Coere on a new device.",
  reset: "Use this code to set a new password for your Coere account.",
  add_email: "Use this code to add this email to your Coere account.",
};

const IGNORE = "If you did not ask for this, you can ignore this email. Nobody can use the code without your password.";
const IGNORE_RESET = "If you did not ask for this, you can ignore this email. Your password stays as it is.";

function page(lines: string[], code?: string): string {
  const para = (t: string) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#171717">${t}</p>`;
  const codeBlock = code ? `<p style="margin:8px 0 24px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;letter-spacing:6px;color:#0a0a0a">${code}</p>` : "";
  const [first, ...rest] = lines;
  return [
    '<!doctype html><html><body style="margin:0;padding:0;background:#ffffff">',
    '<div style="max-width:480px;margin:0 auto;padding:32px 24px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif">',
    '<p style="margin:0 0 24px;font-size:16px;font-weight:600;color:#0a0a0a">Coere</p>',
    para(first ?? ""),
    codeBlock,
    ...rest.map((l) => `<p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#737373">${l}</p>`),
    "</div></body></html>",
  ].join("");
}

/** The email that carries a code. */
export function codeEmail(purpose: CodePurpose, code: string): EmailMessage {
  if (!/^\d{6}$/.test(code)) throw new Error("a code is six digits");
  const lasts = `The code works for ${CODE_MINUTES} minutes.`;
  const ignore = purpose === "reset" ? IGNORE_RESET : IGNORE;
  return {
    subject: `${code} is your Coere code`,
    text: `${WHY[purpose]}\n\n${code}\n\n${lasts}\n${ignore}\n\nCoere\n`,
    html: page([WHY[purpose], lasts, ignore], code),
  };
}

/**
 * Sent instead of a code when someone signs up with an address that already
 * has an account, or tries to add it to another account, so the form never
 * says which addresses have one.
 */
export function alreadyRegisteredEmail(purpose: "sign_up" | "add_email" = "sign_up"): EmailMessage {
  const first =
    purpose === "add_email"
      ? "Someone tried to add this email to another Coere account, but it already has an account of its own. Nothing was changed."
      : "Someone tried to make a new Coere account with this email, but it already has one.";
  const second =
    purpose === "add_email"
      ? "If that was you, use another email for the other account. If it was not you, you can ignore this email."
      : "If that was you, sign in instead, or set a new password from the sign in page. If it was not you, you can ignore this email.";
  return { subject: "You already have a Coere account", text: `${first}\n\n${second}\n\nCoere\n`, html: page([first, second]) };
}

/** The admin Email page's check that sending works. */
export function adminCheckEmail(): EmailMessage {
  const first = "This email was sent from the Coere admin panel to check that sending works.";
  const second = "If it reached you, email for sign up and sign in works too.";
  return { subject: "Coere email check", text: `${first}\n\n${second}\n\nCoere\n`, html: page([first, second]) };
}
