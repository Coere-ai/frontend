import { createHmac } from "node:crypto";

import { limitUnit } from "./ip";

/**
 * The shared rate limiter (docs/security.md 2), without the database, so the
 * tests hand it a stand in.
 *
 * Every limit is one row of LIMITS: a fixed window of `windowSeconds` that
 * allows `max` hits. The count lives in Postgres (rate_limit_hit, migration
 * 20261203000000_security_core), so it holds across every server instance;
 * serverless instances share no memory, and a limit kept in one instance's
 * memory gave each new instance a fresh budget.
 *
 * The key is a keyed hash of what is limited ("ip:203.0.113.7",
 * "user:<id>"), the same hash for that thing in every bucket, so an
 * operator's lift clears it everywhere at once. No address, email or
 * username reaches the table.
 *
 * When the database cannot answer (no settings, the migration not run yet,
 * an outage), the same rule is applied in this instance's memory. That is
 * weaker, but it never fails open and never locks everyone out.
 */

export interface LimitRule {
  max: number;
  windowSeconds: number;
}

/**
 * Every limit the site keeps, by bucket. A bucket name is "<what>.<per>".
 * Later packages add their own rows here.
 */
export const LIMITS = {
  /** Sign in and every check of a current password: per address, then per username (docs/accounts.md 3.1). */
  "sign_in.ip": { max: 10, windowSeconds: 15 * 60 },
  "sign_in.user": { max: 50, windowSeconds: 15 * 60 },
  /** Sign up attempts per address an hour. */
  "sign_up.ip": { max: 10, windowSeconds: 3600 },
  /**
   * A network that signed in to a username lately (a mark, not a limit). It
   * lets the owner past "sign_in.user" when others spent that username's
   * budget. The window is fixed, so a mark lasts up to 7 days.
   */
  "sign_in.known": { max: 1_000_000_000, windowSeconds: 7 * 86400 },
  /** The admin sign in form, per address. */
  "admin_sign_in.ip": { max: 10, windowSeconds: 15 * 60 },
  /**
   * Failed admin sign ins from every address together. Once spent, the form
   * refuses everyone but SECURITY_ALLOW_IPS until the hour ends, so rotating
   * addresses buys no more guesses at the one shared password.
   */
  "admin_sign_in.all": { max: 30, windowSeconds: 3600 },
  /** Every admin write, per address, so a stolen admin cookie in a loop is slowed and seen. */
  "admin_action.ip": { max: 120, windowSeconds: 60 },
  /** The admin assistant's turns, per address, on top of the admin write limit: each turn may make a few AI calls. */
  "admin_assistant.ip": { max: 20, windowSeconds: 60 },
  /** Security console writes (blocks, unblocks, lifts), per address. */
  "admin_security.ip": { max: 30, windowSeconds: 60 },
  /** Row edits, inserts and deletes from the Database page's table browser, per address, on top of the admin write limit. */
  "admin_rows.ip": { max: 60, windowSeconds: 60 },
  /** Reset memory on an account's page, in the terminal or by the assistant, per address, on top of the admin write limit. */
  "admin_memory_reset.ip": { max: 10, windowSeconds: 3600 },
  /** Reset everything on an account's page, in the terminal or by the assistant, per address, on top of the admin write limit. */
  "admin_full_reset.ip": { max: 10, windowSeconds: 3600 },
  /** Row reads of the table browser, per address: a page of rows, one row, or one email revealed. */
  "admin_rows_read.ip": { max: 600, windowSeconds: 60 },
  /** The extension's code for token trade, per address. */
  "token.ip": { max: 20, windowSeconds: 60 },
  /** Connect codes made per account. */
  "connect_code.user": { max: 20, windowSeconds: 15 * 60 },
  /** Organization invites sent per account. */
  "org_invite.user": { max: 30, windowSeconds: 3600 },
  /** The Coere Connect and Teams interest forms, per address. */
  "interest.ip": { max: 5, windowSeconds: 60 },
  "interest.email": { max: 5, windowSeconds: 60 },
  /** The developer waitlist form, per address. */
  "waitlist.ip": { max: 5, windowSeconds: 60 },
  "waitlist.email": { max: 5, windowSeconds: 60 },
  /** Download my data, per account. */
  "export.user": { max: 5, windowSeconds: 3600 },
  /** Download memory file links, per account. */
  "memory_file.user": { max: 20, windowSeconds: 3600 },
  /**
   * Every AI request (the Anthropic and Jev routes), per address, per
   * account and per account a day (docs/accounts.md 8.10). A memory build
   * makes about 300 model calls a minute and a few thousand Haiku sorts, so
   * these sit well above one build and stop a loop or a stolen token. The
   * spend ceiling is what bounds the money; these bound the count, which
   * matters most for the free calls such as token counts.
   */
  "ai.ip": { max: 6000, windowSeconds: 60 },
  "ai.user": { max: 3000, windowSeconds: 60 },
  "ai.user_day": { max: 200_000, windowSeconds: 86400 },
  /**
   * Thin v4's cloud routes (/api/v1/cloud, coere-v2 docs/design/v4-thin.md
   * 11), on top of each route's per device lane (src/lib/v1/lanes.ts): every
   * signed in call per address and per account a minute, and per account a
   * day. Importing asks while the person types, about 600 a minute at most
   * per browser, so these sit above a few busy browsers and stop a loop or a
   * stolen token.
   */
  "cloud.ip": { max: 6000, windowSeconds: 60 },
  "cloud.user": { max: 3000, windowSeconds: 60 },
  "cloud.user_day": { max: 300_000, windowSeconds: 86400 },
  /** Chat uploads per account a day, counted in KiB on the wire: 2 GiB (4.2). */
  "cloud.chats.user_day": { max: 2 * 1024 * 1024, windowSeconds: 86400 },
  /** Frame sign ins (a ticket traded for the coere_app cookie), per address. */
  "cloud.session.ip": { max: 60, windowSeconds: 60 },
  /**
   * Marks, never refusals (src/lib/v1/cloud/reads.ts; v4-thin.md 11): chat
   * body reads a UTC day, per account and for every account together. The
   * read that passes either writes cloud_bulk_read. A person reads a few
   * dozen chats a day in the Library; 2,000 is a scrape, and 50,000 across
   * every account is far past the fleet's normal day.
   */
  "cloud.reads.user_day": { max: 2000, windowSeconds: 86400 },
  "cloud.reads.all_day": { max: 50_000, windowSeconds: 86400 },
  /** Accounts made from one address a day (docs/accounts.md 3.2). Taken before the account is made, given back when making it fails. */
  "sign_up.ip_day": { max: 3, windowSeconds: 86400 },
  /**
   * Email codes (docs/security.md 10). Codes anyone can ask for without a
   * password (sign up, reset) are kept apart from codes that follow a right
   * password (sign in, adding an email), so nobody can spend an owner's
   * sign in codes by asking for resets. Per address: 10 an hour without a
   * password, 40 an hour after one, so a class behind one school address
   * still gets its sign in codes.
   */
  "email_code.ip": { max: 10, windowSeconds: 3600 },
  "email_code.ip_signed": { max: 40, windowSeconds: 3600 },
  /** Sign in codes to an account's own email: 5 an hour and 15 a day, so codes guessed at 5 tries each stay far below one in a million a day. */
  "email_code.email": { max: 5, windowSeconds: 3600 },
  "email_code.email_day": { max: 15, windowSeconds: 86400 },
  /**
   * Every other code to one email address (sign up, reset, adding an email,
   * and the emails that say an address already has an account): 3 an hour
   * from one address to one email, and 20 a day to one email from anywhere.
   */
  "email_code.pair": { max: 3, windowSeconds: 3600 },
  "email_code.open_day": { max: 20, windowSeconds: 86400 },
  /** Addresses an older account may try to add, an hour, checked before the address is looked up. */
  "add_email.user": { max: 10, windowSeconds: 3600 },
  /** Tries at an email code, per address, on top of each code's own 5. */
  "code_try.ip": { max: 30, windowSeconds: 15 * 60 },
  /** Password reset requests, per address. */
  "reset.ip": { max: 10, windowSeconds: 3600 },
  /** The admin Email page's check email, per address. */
  "email_check.ip": { max: 5, windowSeconds: 3600 },
  /** Resend's webhook, per address. Opens and clicks of a campaign come in bursts, and Resend retries a 429 later. */
  "email_webhook.ip": { max: 3000, windowSeconds: 60 },
  /** Campaigns started from the admin Email page, per address (docs/admin.md, Emails). */
  "email_campaign.ip": { max: 20, windowSeconds: 3600 },
  /** Check copies of a template the admin sends to their own address, per address. */
  "email_campaign_check.ip": { max: 30, windowSeconds: 3600 },
  /** The unsubscribe link and its one click post, per address. */
  "email_unsubscribe.ip": { max: 60, windowSeconds: 60 },
  /** The extension's anonymous install ping, per address (docs/accounts.md 8.13). */
  "install.ip": { max: 30, windowSeconds: 3600 },
  /** Invite opens, Get started and referral links, per address. Past it nothing is counted or set. */
  "growth_open.ip": { max: 60, windowSeconds: 60 },
  /** The goodbye page with an install id, and its reason form, per address. */
  "goodbye.ip": { max: 20, windowSeconds: 3600 },
  /** Invite or referral codes typed on the sign up page, per address. */
  "growth_code.ip": { max: 20, windowSeconds: 3600 },
  /** The Copy link button of Refer a friend, per account. */
  "referral_copy.user": { max: 30, windowSeconds: 3600 },
  /**
   * The public request forms (docs/security.md 13), per address: Contact 5
   * each 10 minutes, Request access and a job application 5 an hour each.
   * And per email address across all three, 3 an hour, so nobody fills
   * someone else's inbox with thank you emails.
   */
  "contact.ip": { max: 5, windowSeconds: 600 },
  "access.ip": { max: 5, windowSeconds: 3600 },
  "apply.ip": { max: 5, windowSeconds: 3600 },
  "request.email": { max: 3, windowSeconds: 3600 },
  /** Browser error batches from the site and the extension's pages, per address (docs/security.md 17). A page sends a few a minute at most. */
  "dev_error.ip": { max: 60, windowSeconds: 60 },
} as const satisfies Record<string, LimitRule>;

export type LimitName = keyof typeof LIMITS;

export type LimitAnswer = { allowed: true; hits: number } | { allowed: false; hits: number; retryAfterSeconds: number };

export type LimitRpc = (
  fn: "rate_limit_hit",
  args: { p_bucket: string; p_key: string; p_max: number; p_window_seconds: number; p_cost: number },
) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;

/** The secret behind every limiter key: SECURITY_SALT, or the server's secret key when it is unset. */
export function limitSecret(env: Record<string, string | undefined> = process.env): string {
  return env.SECURITY_SALT || env.SUPABASE_SECRET_KEY || "coere";
}

/** The keyed hash of one limited thing: 32 hex characters of HMAC-SHA256. */
export function limitKey(subject: string, secret: string = limitSecret()): string {
  return createHmac("sha256", secret).update(subject).digest("hex").slice(0, 32);
}

/**
 * The subject for an address: its limit unit (ip.ts limitUnit), so every
 * spelling of one address, and every address in one IPv6 /64, is one
 * budget. A header that is not one address shares the "unknown" budget.
 */
export const ipSubject = (address: string | null): string => `ip:${limitUnit(address) ?? "unknown"}`;
export const userSubject = (id: string): string => `user:${id}`;
export const deviceSubject = (id: string): string => `device:${id}`;

/** Reads rate_limit_hit's answer; null for anything else. */
export function readAnswer(data: unknown): LimitAnswer | null {
  if (typeof data !== "object" || data === null) return null;
  const d = data as { allowed?: unknown; hits?: unknown; retry_after?: unknown };
  if (typeof d.allowed !== "boolean" || typeof d.hits !== "number") return null;
  if (d.allowed) return { allowed: true, hits: d.hits };
  const retry = typeof d.retry_after === "number" && d.retry_after > 0 ? Math.ceil(d.retry_after) : 1;
  return { allowed: false, hits: d.hits, retryAfterSeconds: retry };
}

/** The same fixed window kept in memory, for when the database cannot answer. */
export function createMemoryWindows(now: () => number = Date.now) {
  const windows = new Map<string, { hits: number; resetAt: number }>();
  let sweepAt = 10_000;
  return {
    hit(bucket: string, key: string, rule: LimitRule, cost: number): LimitAnswer {
      const t = now();
      const id = `${bucket}|${key}`;
      let w = windows.get(id);
      if (!w || t >= w.resetAt) {
        if (cost <= 0) return { allowed: true, hits: 0 };
        w = { hits: 0, resetAt: t + rule.windowSeconds * 1000 };
        windows.set(id, w);
        if (windows.size > sweepAt) {
          for (const [k, v] of windows) if (t >= v.resetAt) windows.delete(k);
          sweepAt = Math.max(10_000, windows.size * 2);
        }
      }
      w.hits = Math.max(0, w.hits + cost);
      if (w.hits <= rule.max) return { allowed: true, hits: w.hits };
      return { allowed: false, hits: w.hits, retryAfterSeconds: Math.max(1, Math.ceil((w.resetAt - t) / 1000)) };
    },
  };
}

export interface SharedLimiter {
  /** Counts one hit (or `cost`) of `subject` in the bucket and answers whether it is allowed. Never throws. */
  hit(name: LimitName, subject: string, cost?: number): Promise<LimitAnswer>;
  /** Gives one hit back, for a try that did nothing (a failed export). Never throws. */
  refund(name: LimitName, subject: string): Promise<void>;
  /** Reads the count without adding to it. Never throws. */
  peek(name: LimitName, subject: string): Promise<LimitAnswer>;
}

/**
 * `rpc` is null when there is no database at all. `secret` keys the hashes.
 * `onFallback` hears each time the memory windows answered instead.
 */
export function createSharedLimiter(o: {
  rpc: LimitRpc | null;
  secret?: () => string;
  now?: () => number;
  onFallback?: (name: string, code: string) => void;
}): SharedLimiter {
  const memory = createMemoryWindows(o.now);
  const secret = o.secret ?? (() => limitSecret());

  async function run(name: LimitName, subject: string, cost: number): Promise<LimitAnswer> {
    const rule: LimitRule = LIMITS[name];
    const key = limitKey(subject, secret());
    if (o.rpc) {
      try {
        const { data, error } = await o.rpc("rate_limit_hit", { p_bucket: name, p_key: key, p_max: rule.max, p_window_seconds: rule.windowSeconds, p_cost: cost });
        const answer = error ? null : readAnswer(data);
        if (answer) return answer;
        o.onFallback?.(name, error?.code ?? "bad_answer");
      } catch {
        o.onFallback?.(name, "threw");
      }
    }
    return memory.hit(name, key, rule, cost);
  }

  return {
    hit: (name, subject, cost = 1) => run(name, subject, Math.max(1, Math.floor(cost))),
    async refund(name, subject) {
      await run(name, subject, -1);
    },
    peek: (name, subject) => run(name, subject, 0),
  };
}
