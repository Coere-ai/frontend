import type { EmailMessage } from "./templates";

/**
 * The classic emails the request forms send: one white card on a light
 * grey page, dark text, one accent colour (Coere blue) for the one button,
 * a 600 px table with inline styles, so every mail app draws it the same.
 * Each has a plain text part that says the same.
 *
 * Nothing a stranger typed goes into an email a stranger's address gets:
 * the thank you emails carry fixed words only, so the forms cannot be used
 * to send someone else a message of an attacker's choosing. The one email
 * that carries what was typed is the notice to the admin's own address,
 * and every value in it is escaped.
 */

const ACCENT = "#5267f7";
const INK = "#0a0a0a";
const TEXT = "#3f3f46";
const QUIET = "#71717a";
const PAGE = "#f4f4f5";
const LINE = "#e4e4e7";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

/** The site every link in these emails points to. */
export const CLASSIC_SITE = "https://www.coere.ai";

/** Escapes a value for HTML text or a double quoted attribute. */
export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

interface Classic {
  subject: string;
  /** Hidden text some mail apps show beside the subject. */
  preview: string;
  heading: string;
  lines: string[];
  button?: { label: string; href: string };
  /** A short quiet line under the button. */
  note?: string;
}

function classicHtml(c: Classic): string {
  const e = escapeHtml;
  const para = (t: string) => `<p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.6;color:${TEXT}">${e(t)}</p>`;
  const button = c.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px"><tr><td align="center" bgcolor="${ACCENT}" style="border-radius:8px;background:${ACCENT}"><a href="${e(c.button.href)}" target="_blank" style="display:inline-block;padding:13px 28px;font-family:${FONT};font-size:16px;font-weight:600;line-height:1;color:#ffffff;text-decoration:none;border-radius:8px">${e(c.button.label)}</a></td></tr></table>`
    : "";
  const note = c.note ? `<p style="margin:0;font-family:${FONT};font-size:14px;line-height:1.6;color:${QUIET}">${e(c.note)}</p>` : "";
  return [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${e(c.subject)}</title></head>`,
    `<body style="margin:0;padding:0;background:${PAGE}">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${e(c.preview)}</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${PAGE}"><tr><td align="center" style="padding:40px 16px">`,
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid ${LINE};border-radius:12px">`,
    `<tr><td style="padding:36px 40px 0;font-family:${FONT};font-size:22px;font-weight:700;letter-spacing:-0.5px;color:${INK}">Coere</td></tr>`,
    `<tr><td style="padding:28px 40px 36px">`,
    `<h1 style="margin:0 0 16px;font-family:${FONT};font-size:26px;line-height:1.25;font-weight:600;color:${INK}">${e(c.heading)}</h1>`,
    ...c.lines.map(para),
    button,
    note,
    `</td></tr></table>`,
    `<p style="margin:24px 0 0;font-family:${FONT};font-size:12px;line-height:1.5;color:${QUIET}">Coere, <a href="${CLASSIC_SITE}" style="color:${QUIET}">coere.ai</a></p>`,
    `</td></tr></table></body></html>`,
  ].join("");
}

function classicText(c: Classic): string {
  return [c.heading, "", ...c.lines.flatMap((l) => [l, ""]), ...(c.button ? [`${c.button.label}: ${c.button.href}`, ""] : []), ...(c.note ? [c.note, ""] : []), "Coere", "coere.ai", ""].join("\n");
}

function classic(c: Classic): EmailMessage {
  return { subject: c.subject, text: classicText(c), html: classicHtml(c) };
}

/** An invite link as inviteLink() makes it. Anything else is refused, so nothing else reaches the button. */
const INVITE_LINK = /^https:\/\/(?:www\.coere\.ai|localhost(?::\d{2,5})?)\/welcome\/[0-9A-Za-z]{22}$/;

/** Sent when an admin approves an access request: the personal invite link behind one button. */
export function accessApprovedEmail(link: string, days = 30): EmailMessage {
  if (!INVITE_LINK.test(link)) throw new Error("an approval carries an invite link");
  return classic({
    subject: "Your access to Coere is approved",
    preview: "Welcome to Coere Premium.",
    heading: "Your access is approved",
    lines: ["Welcome to Coere Premium."],
    button: { label: "Get started", href: link },
    note: `This link is just for you and works for ${days} days.`,
  });
}

/** Sent once when someone asks for access, so they know it arrived. */
export function accessReceivedEmail(): EmailMessage {
  return classic({
    subject: "Thanks for your request",
    preview: "We got your request for access to Coere.",
    heading: "Thanks for your request",
    lines: ["We got your request for access to Coere. We will email you when it is approved."],
    note: "If you did not ask for this, you can ignore this email.",
  });
}

/** Sent only when the admin ticks it while declining. Off by default. */
export function accessDeclinedEmail(): EmailMessage {
  return classic({
    subject: "Your request for Coere",
    preview: "Thanks for asking for access to Coere.",
    heading: "Thanks for your interest",
    lines: ["We cannot give you access to Coere yet. We will write again when we open to more people."],
  });
}

/** Sent when an application arrives. The role title comes from the site's own list. */
export function applicationReceivedEmail(roleTitle: string, keepMonths = 12): EmailMessage {
  if (!/^[A-Za-z ]{2,60}$/.test(roleTitle)) throw new Error("a role title is plain words");
  return classic({
    subject: "Application received",
    preview: `Thanks for applying to Coere as ${roleTitle}.`,
    heading: "Application received",
    lines: [`Thanks for applying to be our ${roleTitle}. We read every application and reply by email.`],
    note: `We keep your application for ${keepMonths} months, then delete it.`,
  });
}

/** The short notice to ADMIN_NOTIFY_EMAIL that a form was sent. Every value is escaped. */
export function adminNoticeEmail(o: { what: string; lines: string[]; path: string }): EmailMessage {
  return classic({
    subject: `New ${o.what} on coere.ai`,
    preview: o.lines[0] ?? "",
    heading: `New ${o.what}`,
    lines: o.lines,
    button: { label: "Open the admin panel", href: `${CLASSIC_SITE}${o.path}` },
  });
}
