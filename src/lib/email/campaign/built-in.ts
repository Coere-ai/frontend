import { adminCheckEmail, alreadyRegisteredEmail, codeEmail } from "../templates";

/**
 * The emails the site sends on its own, shown read only on the Templates
 * tab beside the admin's own (docs/admin.md, Emails), each drawn with a
 * sample code. They live in src/lib/email/templates.ts and change only with
 * the code. A new built in email is added to this list.
 */

export interface BuiltInTemplate {
  id: string;
  name: string;
  /** When the site sends it. */
  line: string;
  subject: string;
  preheader: null;
  html: string;
  text: string;
}

const SAMPLE_CODE = "482913";

export function builtInTemplates(): BuiltInTemplate[] {
  const one = (id: string, name: string, line: string, m: { subject: string; html: string; text: string }): BuiltInTemplate => ({ id: `builtin-${id}`, name, line, subject: m.subject, preheader: null, html: m.html, text: m.text });
  return [
    one("sign_up_code", "Sign up code", "Sent when someone makes an account.", codeEmail("sign_up", SAMPLE_CODE)),
    one("sign_in_code", "New device code", "Sent when someone signs in on a new device.", codeEmail("sign_in", SAMPLE_CODE)),
    one("reset_code", "Password reset code", "Sent when someone sets a new password.", codeEmail("reset", SAMPLE_CODE)),
    one("add_email_code", "Add an email code", "Sent when an older account adds its email.", codeEmail("add_email", SAMPLE_CODE)),
    one("already_registered", "Already has an account", "Sent in place of a code when the address already has an account.", alreadyRegisteredEmail()),
    one("admin_check", "Admin check", "The check email from the Setup tab.", adminCheckEmail()),
  ];
}
