/**
 * How this server sends email (docs/launch.md, Email):
 *
 * - "resend": RESEND_API_KEY and EMAIL_FROM are both set.
 * - "sink": neither key is set and this is a local or check run. Messages
 *   are kept in a local folder (sink.ts) and never leave the machine. The
 *   sink never runs in production: not when NODE_ENV is production, and
 *   never on Vercel, whatever else is set.
 * - "off": anything else. Sign up and sign in then say plainly that email
 *   is not set up, and nothing else breaks.
 */

export type EmailSetup = { mode: "resend"; apiKey: string; from: string } | { mode: "sink" } | { mode: "off"; missing: string[] };

/** An address Resend takes: "name@domain" or "Name <name@domain>". */
const FROM = /^(?:[^<>\r\n]{1,80} )?<?[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>?$/;

export function sinkAllowed(env: Record<string, string | undefined>): boolean {
  return env.NODE_ENV !== "production" && !env.VERCEL && !env.VERCEL_ENV;
}

export function emailSetup(env: Record<string, string | undefined> = process.env): EmailSetup {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (apiKey && from && FROM.test(from)) return { mode: "resend", apiKey, from };
  if (!apiKey && !from && sinkAllowed(env)) return { mode: "sink" };
  const missing = [...(apiKey ? [] : ["RESEND_API_KEY"]), ...(from && FROM.test(from) ? [] : ["EMAIL_FROM"])];
  return { mode: "off", missing };
}

/** The address part of EMAIL_FROM, for the admin page. */
export function fromAddress(from: string): string {
  const m = /<([^<>]+)>/.exec(from);
  return (m ? m[1] : from).trim();
}
