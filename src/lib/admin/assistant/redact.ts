/**
 * What the admin assistant's tools may hand the model. Every answer goes
 * through `forModel` on its way out: keys that name a secret are dropped,
 * invite and referral links lose their code, anything shaped like a token or
 * a key is replaced, emails are replaced unless the admin's question needs
 * them, strings are cut short and lists are capped. Pure, so the tests pin
 * it (docs/admin.md, the assistant).
 */

/** Keys whose value is never sent, whatever it holds. */
const SECRET_KEYS = /^(code|codes|link|links|token|tokens|secret|secrets|password|passwords|cookie|cookies|session|apikey|api_key|key|keyhash|key_hash|confirmword|signature|hash)$/i;

/** An invite or referral link, with or without the host. */
const CODE_LINK = /(\/(?:welcome|r)\/)[A-Za-z0-9_-]{6,}/g;
/** A long run that mixes upper case, lower case and digits: an API key, a token, a code. UUIDs are lower case hex, so they stay. */
const TOKENISH = /\b(?=[A-Za-z0-9_-]*[A-Z])(?=[A-Za-z0-9_-]*[a-z])(?=[A-Za-z0-9_-]*[0-9])[A-Za-z0-9_-]{20,}\b/g;
/** Keys and tokens with a known prefix, however they are cased. */
const PREFIXED = /\b(?:sk-ant-|sk_live_|sk_test_|re_|eyJ)[A-Za-z0-9._-]{8,}/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export const REDACTED = "[redacted]";

export interface RedactOptions {
  /** Keep email addresses, only when the admin's question is about one. */
  emails?: boolean;
  /** The longest string kept, in characters. */
  maxString?: number;
  /** The most items kept in a list. */
  maxItems?: number;
}

export function redactText(s: string, o: RedactOptions = {}): string {
  let out = s.replace(CODE_LINK, `$1${REDACTED}`).replace(PREFIXED, REDACTED).replace(TOKENISH, REDACTED);
  if (!o.emails) out = out.replace(EMAIL, "[email hidden]");
  const max = o.maxString ?? 300;
  return out.length > max ? `${out.slice(0, max)}…` : out;
}

/** A tool's answer, made safe to send: see the file's comment. */
export function forModel(value: unknown, o: RedactOptions = {}, depth = 0): unknown {
  if (depth > 8) return null;
  if (typeof value === "string") return redactText(value, o);
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  if (value === undefined) return null;
  if (Array.isArray(value)) {
    const max = o.maxItems ?? 25;
    const kept = value.slice(0, max).map((v) => forModel(v, o, depth + 1));
    return value.length > max ? [...kept, `${value.length - max} more not shown`] : kept;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEYS.test(k)) continue;
      if (!o.emails && /^(email|emails|to|toAddress|to_address)$/i.test(k)) continue;
      out[k] = forModel(v, o, depth + 1);
    }
    return out;
  }
  return null;
}

/** The answer as the compact JSON a tool result carries, cut at `maxChars`. */
export function toolJson(value: unknown, o: RedactOptions = {}, maxChars = 12_000): string {
  const text = JSON.stringify(forModel(value, o));
  return text.length > maxChars ? `${text.slice(0, maxChars)}…(cut)` : text;
}
