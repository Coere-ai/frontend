/**
 * The words the email steps show, and the shapes of their answers. Pure, so
 * the tests pin them.
 */

export type SendCode = { ok: true; codeId: string } | { ok: false; reason: "wait"; seconds: number } | { ok: false; reason: "limited" | "not_set_up" | "failed" };

export type CheckCode = { ok: true } | { ok: false; reason: "wrong" | "spent" | "expired" | "limited" | "failed" };

/** What a form says for each refusal. */
export function codeRefusal(r: Exclude<CheckCode, { ok: true }>["reason"]): string {
  switch (r) {
    case "wrong":
      return "That code is wrong. Check the email and try again.";
    case "spent":
      return "Too many wrong tries for this code. Send a new one.";
    case "expired":
      return "That code has run out. Send a new one.";
    case "limited":
      return "Too many tries. Wait a few minutes and try again.";
    default:
      return "That did not work. Try again in a minute.";
  }
}

/** What a form says when a code could not be sent. */
export function sendRefusal(r: Exclude<SendCode, { ok: true }>): string {
  switch (r.reason) {
    case "wait":
      return `A code was just sent. You can ask for a new one in ${r.seconds} ${r.seconds === 1 ? "second" : "seconds"}.`;
    case "limited":
      return "Too many codes were sent. Wait an hour and try again.";
    case "not_set_up":
      return NOT_SET_UP;
    default:
      return "We could not send the email. Try again in a minute.";
  }
}

export const NOT_SET_UP = "Email is not set up on this site yet, so this cannot be done right now. Try again later.";

/** "m***@fernhill.co": enough for a person to know which inbox to open. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "your email";
  const local = email.slice(0, at);
  return `${local.slice(0, Math.min(2, local.length - 1) || 1)}***${email.slice(at)}`;
}
