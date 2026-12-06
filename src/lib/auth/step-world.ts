/**
 * A stand in world for the tests of the sign in, sign up and reset steps
 * (sign-in-steps.ts, sign-up-steps.ts, reset-steps.ts). Only the tests
 * import it, and they import it before the step modules: it puts stand ins
 * into the module cache for the cookie jar, the database client, the
 * limiter, the email sender and the account lookups, so the step modules
 * run their real code, with the real code, seal, device and pending
 * modules, against a world the test controls.
 *
 * The code table mirrors migration 20261203100000_email_auth: one new code
 * a minute per purpose and address, 5 tries, used once, and an older code
 * ended only when auth_code_supersede says so.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import path from "node:path";

import { createSharedLimiter, deviceSubject, ipSubject, limitKey, LIMITS, userSubject, type LimitName, type SharedLimiter } from "../security/limit-core";
import { addressOf } from "../security/address";
import { DEVICE_ACCOUNTS_DEFAULT } from "./sign-up-gate";

const SRC = path.join(process.cwd(), "src");
const local = createRequire(`${process.cwd()}/package.json`);
const cache = local.cache as Record<string, unknown>;

function stub(file: string, exports: Record<string, unknown>): void {
  cache[file] = { id: file, filename: file, loaded: true, exports, children: [], paths: [] };
}

const src = (p: string) => path.join(SRC, p);

process.env.SECURITY_SALT = "step-world-secret";
process.env.SUPABASE_URL = "http://127.0.0.1:9";
process.env.SUPABASE_SECRET_KEY = "step-world";

export interface SentEmail {
  kind: string;
  to: string;
  code: string | null;
  id: string | undefined;
}

interface CodeRow {
  id: string;
  purpose: string;
  emailKey: string;
  userId: string | null;
  hash: string;
  tries: number;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
}

export interface Account {
  id: string;
  email: string;
  username: string | null;
  password: string;
}

export type SetCookie = { name: string; value: string; maxAge?: number };

export interface World {
  now: number;
  ready: boolean;
  missingMigration: boolean;
  sendFails: boolean;
  accounts: Account[];
  codes: CodeRow[];
  trusted: Set<string>;
  deviceSignUps: Map<string, number>;
  lifted: Set<string>;
  sent: SentEmail[];
  events: { kind: string; reason?: string }[];
  jar: Map<string, string>;
  setCookies: SetCookie[];
  signedIn: string[];
  made: string[];
  deferred: (() => unknown)[];
  limiter: SharedLimiter;
  rpcCalls: string[];
  /** Install ids the site has heard of, and whether each was removed. */
  installs: Map<string, "known" | "uninstalled">;
  /** What growth_code_kind answers for a code. */
  codeKinds: Map<string, string>;
  /** Growth events that name no account (signup_gate_shown, signup_started). */
  growthEvents: { kind: string; reason: string | null }[];
  /** The arguments of each growth_on_sign_up call. */
  growthSignUps: Record<string, unknown>[];
  /** Makes growth_on_sign_up fail this many times. */
  growthFails: number;
  /** The invite only switch (invite-lock-store.ts). */
  inviteOnly: boolean;
  /** What growth_invite_status answers for a code; absent is no invite. */
  inviteStates: Map<string, string>;
  /** An invite's uses and most uses, as growth_invites keeps them; a code here reads live until it is used up. */
  inviteSeats: Map<string, { uses: number; max: number }>;
  /** The uses sign ups hold while their account is made (growth_invite_holds): hold key to code. */
  inviteHolds: Map<string, string>;
  /** True before file 15 has section I: growth_invite_claim and its friends answer PGRST202. */
  noInviteHolds: boolean;
  /** The request headers next/headers' headers() answers, for the server action. */
  head: Headers;
  /** Emails with an approved access request, and the invite each approval made when it still works (approved-access.ts). */
  approved: Map<string, string | null>;
}

/** Everything a test may set or read. `reset()` puts it back before each test. */
export const world: World = {
  now: Date.now(),
  ready: true,
  /** True before migration 20261203100000 runs: every function it adds answers PGRST202. */
  missingMigration: false,
  /** Makes the next sends fail the way Resend refusing them would. */
  sendFails: false,
  accounts: [] as Account[],
  codes: [] as CodeRow[],
  trusted: new Set<string>(),
  deviceSignUps: new Map<string, number>(),
  lifted: new Set<string>(),
  sent: [] as SentEmail[],
  events: [] as { kind: string; reason?: string }[],
  jar: new Map<string, string>(),
  setCookies: [] as SetCookie[],
  signedIn: [] as string[],
  made: [] as string[],
  deferred: [] as (() => unknown)[],
  limiter: createSharedLimiter({ rpc: null, secret: () => "step-world", now: () => world.now }),
  rpcCalls: [] as string[],
  installs: new Map(),
  codeKinds: new Map(),
  growthEvents: [],
  growthSignUps: [],
  growthFails: 0,
  inviteOnly: false,
  inviteStates: new Map(),
  inviteSeats: new Map(),
  inviteHolds: new Map(),
  noInviteHolds: false,
  head: new Headers({ "x-forwarded-for": "203.0.113.10" }),
  approved: new Map(),
};

export function reset(): void {
  world.now = Date.now();
  world.ready = true;
  world.missingMigration = false;
  world.sendFails = false;
  world.accounts = [];
  world.codes = [];
  world.trusted = new Set();
  world.deviceSignUps = new Map();
  world.lifted = new Set();
  world.sent = [];
  world.events = [];
  world.jar = new Map();
  world.setCookies = [];
  world.signedIn = [];
  world.made = [];
  world.deferred = [];
  world.limiter = createSharedLimiter({ rpc: null, secret: () => "step-world", now: () => world.now });
  world.rpcCalls = [];
  world.installs = new Map();
  world.codeKinds = new Map();
  world.growthEvents = [];
  world.growthSignUps = [];
  world.growthFails = 0;
  world.inviteOnly = false;
  world.inviteStates = new Map();
  world.approved = new Map();
  world.inviteSeats = new Map();
  world.inviteHolds = new Map();
  world.noInviteHolds = false;
  world.head = new Headers({ "x-forwarded-for": "203.0.113.10" });
}

/** A fresh browser: an empty cookie jar, and no record of what was set. */
export function newBrowser(): void {
  world.jar = new Map();
  world.setCookies = [];
}

const browsers = new AsyncLocalStorage<Map<string, string>>();

/** Runs `fn` in a browser of its own, so steps running at once each keep their own cookies. */
export function inBrowser<T>(jar: Map<string, string>, fn: () => Promise<T>): Promise<T> {
  return browsers.run(jar, fn);
}

/** Starts a new response: forgets what the last one set, keeps the jar. */
export function nextResponse(): void {
  world.setCookies = [];
}

/** The names of the cookies the last response set. */
export const cookieNames = (): string[] => [...new Set(world.setCookies.map((c) => c.name))].sort();

/** Moves the clock on, for the one minute rule and the limiter windows. */
export function advance(seconds: number): void {
  world.now += seconds * 1000;
}

/** Runs the work a step put off until after its answer (Next's `after`). */
export async function runDeferred(): Promise<void> {
  while (world.deferred.length > 0) await world.deferred.shift()?.();
}

/** The code in the newest email to `to`. */
export function lastCode(to: string): string | null {
  for (let i = world.sent.length - 1; i >= 0; i -= 1) if (world.sent[i].to === to) return world.sent[i].code;
  return null;
}

const missing = { data: null, error: { code: "PGRST202" } };
const ok = (data: unknown) => ({ data, error: null });

/** Where an invite stands: its seats when the test set them, else what inviteStates says. */
function inviteStatus(code: string): string | undefined {
  const seats = world.inviteSeats.get(code);
  if (seats) return seats.uses >= seats.max ? "used_up" : "live";
  return world.inviteStates.get(code);
}

/** growth_redeem_invite's count: one more use while one is left. */
function redeem(code: string): string {
  const seats = world.inviteSeats.get(code);
  if (!seats) return inviteStatus(code) === "live" || inviteStatus(code) === undefined ? "redeemed" : String(inviteStatus(code));
  if (seats.uses >= seats.max) return "used_up";
  seats.uses += 1;
  return "redeemed";
}

function giveBack(hold: string): boolean {
  const code = world.inviteHolds.get(hold);
  if (code === undefined) return false;
  world.inviteHolds.delete(hold);
  const seats = world.inviteSeats.get(code);
  if (seats) seats.uses = Math.max(0, seats.uses - 1);
  return true;
}

function onSignUp(a: Record<string, unknown>) {
  world.growthSignUps.push(a);
  const invite = a.p_invite ? redeem(String(a.p_invite)) : null;
  return ok({ source: invite === "redeemed" ? "invite" : a.p_referral ? "referral" : "organic", invite, referral: a.p_referral ? "pending" : null });
}

const rpcs: Record<string, (a: Record<string, unknown>) => unknown> = {
  auth_code_start(a) {
    const last = Math.max(0, ...world.codes.filter((c) => c.purpose === a.p_purpose && c.emailKey === a.p_email_key).map((c) => c.createdAt));
    if (last > world.now - 60_000) return ok({ ok: false, wait: Math.max(1, Math.ceil((last + 60_000 - world.now) / 1000)) });
    world.codes.push({
      id: String(a.p_id), purpose: String(a.p_purpose), emailKey: String(a.p_email_key), userId: (a.p_user as string | null) ?? null,
      hash: String(a.p_code_hash), tries: 0, createdAt: world.now, expiresAt: world.now + Number(a.p_minutes) * 60_000, usedAt: null,
    });
    return ok({ ok: true, wait: 0 });
  },
  auth_code_supersede(a) {
    const row = world.codes.find((c) => c.id === a.p_id);
    if (!row) return ok(0);
    let n = 0;
    for (const c of world.codes) {
      if (c.id !== row.id && c.purpose === row.purpose && c.emailKey === row.emailKey && c.usedAt === null && c.createdAt <= row.createdAt) {
        c.usedAt = world.now;
        n += 1;
      }
    }
    return ok(n);
  },
  auth_code_take(a) {
    const row = world.codes.find((c) => c.id === a.p_id && c.purpose === a.p_purpose);
    if (!row) return ok({ state: "missing" });
    if (row.usedAt === null && row.expiresAt > world.now && row.tries < 5) {
      row.tries += 1;
      return ok({ state: "ok", code_hash: row.hash, user_id: row.userId });
    }
    if (row.usedAt !== null) return ok({ state: "used" });
    if (row.expiresAt <= world.now) return ok({ state: "expired" });
    return ok({ state: "spent" });
  },
  auth_code_use(a) {
    const row = world.codes.find((c) => c.id === a.p_id);
    if (!row || row.usedAt !== null || row.expiresAt <= world.now) return ok(false);
    row.usedAt = world.now;
    return ok(true);
  },
  device_trusted: (a) => ok(world.trusted.has(`${a.p_user}|${a.p_device_key}`)),
  device_trust(a) {
    world.trusted.add(`${a.p_user}|${a.p_device_key}`);
    return ok(null);
  },
  device_trust_clear(a) {
    for (const k of [...world.trusted]) if (k.startsWith(`${a.p_user}|`)) world.trusted.delete(k);
    return ok(null);
  },
  growth_install_state: (a) => ok(world.installs.get(String(a.p_install)) ?? "unknown"),
  growth_code_kind: (a) => ok(world.codeKinds.get(String(a.p_code)) ?? "unknown"),
  growth_invite_status(a) {
    const status = inviteStatus(String(a.p_code));
    return ok(status ? [{ id: 1, name: "Cara", status }] : []);
  },
  growth_invite_claim(a) {
    if (world.noInviteHolds) return missing;
    const code = String(a.p_code);
    const hold = String(a.p_hold);
    if (world.inviteHolds.get(hold) === code) return ok("claimed");
    const status = inviteStatus(code);
    if (status !== "live") return ok(status ?? "unknown");
    const seats = world.inviteSeats.get(code);
    if (seats) seats.uses += 1;
    world.inviteHolds.set(hold, code);
    return ok("claimed");
  },
  growth_invite_release(a) {
    if (world.noInviteHolds) return missing;
    return ok(giveBack(String(a.p_hold)));
  },
  growth_sign_up_settle(a) {
    if (world.noInviteHolds) return missing;
    if (world.growthFails > 0) {
      world.growthFails -= 1;
      return { data: null, error: { code: "57014" } };
    }
    giveBack(String(a.p_hold));
    const rest = { ...a };
    delete rest.p_hold;
    return onSignUp(rest);
  },
  growth_event(a) {
    world.growthEvents.push({ kind: String(a.p_kind), reason: (a.p_reason as string | null) ?? null });
    return ok(null);
  },
  growth_on_sign_up(a) {
    if (world.growthFails > 0) {
      world.growthFails -= 1;
      return { data: null, error: { code: "57014" } };
    }
    return onSignUp(a);
  },
  device_sign_up_limit: () => ok(DEVICE_ACCOUNTS_DEFAULT),
  device_sign_up_taken: (a) => ok((world.deviceSignUps.get(String(a.p_device_key)) ?? 0) >= DEVICE_ACCOUNTS_DEFAULT),
  device_sign_up_claim(a) {
    const key = String(a.p_device_key);
    const n = world.deviceSignUps.get(key) ?? 0;
    if (n >= DEVICE_ACCOUNTS_DEFAULT && !a.p_lifted) return ok(false);
    world.deviceSignUps.set(key, n + 1);
    return ok(true);
  },
};

const client = {
  async rpc(fn: string, args: Record<string, unknown>) {
    world.rpcCalls.push(fn);
    const run = rpcs[fn];
    if (!run) throw new Error(`no stand in for ${fn}`);
    if (world.missingMigration) return missing;
    return run(args);
  },
  auth: {
    admin: {
      async updateUserById(id: string, patch: { password?: string; email?: string }) {
        const account = world.accounts.find((a) => a.id === id);
        if (!account) return { data: { user: null }, error: { code: "user_not_found" } };
        if (patch.email && world.accounts.some((a) => a.id !== id && a.email === patch.email)) return { data: { user: null }, error: { code: "email_exists" } };
        if (patch.password) account.password = patch.password;
        if (patch.email) account.email = patch.email;
        return { data: { user: { id, email: account.email } }, error: null };
      },
    },
  },
};

const byEmail = (email: string) => world.accounts.find((a) => a.email === email) ?? null;
const ref = (a: Account | null) => (a ? { id: a.id, email: a.email, username: a.username } : null);

const hit = (name: LimitName, subject: string, cost = 1) => world.limiter.hit(name, subject, cost);

stub(local.resolve("server-only"), {});
stub(local.resolve("next/headers"), {
  async headers() {
    return world.head;
  },
  async cookies() {
    const jar = browsers.getStore() ?? world.jar;
    return {
      get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) as string } : undefined),
      has: (name: string) => jar.has(name),
      set(name: string, value: string, options: { maxAge?: number } = {}) {
        world.setCookies.push({ name, value, maxAge: options.maxAge });
        if (options.maxAge === 0) jar.delete(name);
        else jar.set(name, value);
      },
    };
  },
});
stub(src("lib/growth/invite-lock-store.ts"), {
  inviteLockOn: async () => world.inviteOnly,
});
stub(local.resolve("next/navigation"), {
  redirect(to: string): never {
    throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${to};307;` });
  },
});
stub(local.resolve("next/server"), {
  after(fn: () => unknown) {
    world.deferred.push(fn);
  },
});
stub(src("lib/supabase.ts"), { supabase: () => client, supabaseConfigured: () => true });
stub(src("lib/growth/approved-access.ts"), {
  approvedAccess: async (email: string) => (world.approved.has(email) ? { invite: world.approved.get(email) ?? null } : null),
});
stub(src("lib/supabase/server.ts"), { accountsConfigured: () => true, sessionClient: async () => client });
stub(src("lib/security/events.ts"), {
  addressOf,
  async logSecurityEvent(kind: string, o: { reason?: string } = {}) {
    world.events.push({ kind, reason: o.reason });
    return true;
  },
  logSecurityEventAfter(kind: string, o: { reason?: string } = {}) {
    world.events.push({ kind, reason: o.reason });
  },
});
stub(src("lib/security/limit.ts"), {
  LIMITS,
  deviceSubject,
  ipSubject,
  limitKey,
  userSubject,
  hitLimit: hit,
  refundLimit: (name: LimitName, subject: string) => world.limiter.refund(name, subject),
  peekLimit: (name: LimitName, subject: string) => world.limiter.peek(name, subject),
  sharedLimits: { hit: (name: LimitName, subject: string) => hit(name, subject), peek: (name: LimitName, subject: string) => world.limiter.peek(name, subject) },
  isLifted: async (kind: string, subject: string) => world.lifted.has(`${kind}:${subject}`),
});
stub(src("lib/email/send.ts"), {
  async sendEmail(o: { kind: string; to: string; message: { text: string }; idempotencyKey?: string }) {
    if (world.sendFails) return { ok: false, reason: "failed" };
    world.sent.push({ kind: o.kind, to: o.to, code: /\b(\d{6})\b/.exec(o.message.text)?.[1] ?? null, id: o.idempotencyKey });
    return { ok: true };
  },
});
stub(src("lib/account/usage-choice.ts"), { shareUsageAtSignUp: () => false });
stub(src("lib/auth/lookup.ts"), {
  accountByEmail: async (email: string) => ref(byEmail(email)),
  accountByUsername: async (username: string) => ref(world.accounts.find((a) => a.username === username) ?? null),
  usernameTaken: async (username: string) => world.accounts.some((a) => a.username === username),
});
stub(src("lib/auth/guard.ts"), {
  overLimit: async () => false,
  signedInFrom: async () => undefined,
  signUpOverLimit: async () => false,
  wrongAnswerDelay: async () => undefined,
});
stub(src("lib/auth/password-check.ts"), {
  emailStepsReady: () => world.ready,
  async checkPassword(email: string, password: string) {
    const a = byEmail(email);
    return a && a.password === password ? { ok: true, userId: a.id } : { ok: false, reason: "wrong" };
  },
  async signInBrowser(email: string, password: string) {
    const a = byEmail(email);
    if (!a || a.password !== password) return null;
    world.signedIn.push(a.id);
    world.setCookies.push({ name: "sb-session", value: "1" });
    return a.id;
  },
});
stub(src("lib/auth/create-account.ts"), {
  async createAccount(username: string, email: string, password: string) {
    if (world.accounts.some((a) => a.username === username)) return { ok: false, reason: "taken" };
    if (byEmail(email)) return { ok: false, reason: "email_taken" };
    const id = `00000000-0000-4000-8000-${String(world.accounts.length + 1).padStart(12, "0")}`;
    world.accounts.push({ id, email, username, password });
    world.made.push(id);
    return { ok: true, userId: id, email };
  },
  async removeAccount(id: string) {
    world.accounts = world.accounts.filter((a) => a.id !== id);
    world.made = world.made.filter((m) => m !== id);
  },
});

/** Headers from one address. */
export const from = (ip: string): Headers => new Headers({ "x-forwarded-for": ip });

/** A form with these fields. */
export function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

/** Lets the real setTimeout based floors pass at once. */
export function fastTimers(): void {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = ((fn: () => void, _ms?: number, ...rest: unknown[]) => real(fn, 0, ...rest)) as typeof setTimeout;
}

/** A fresh install id, made a minute ago, as a new v4 install sends it. */
export function freshInstallId(now: number = Date.now()): string {
  const hex = (now - 60_000).toString(16).padStart(12, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7d3e-9b1a-4f0c2d8e6a15`;
}
