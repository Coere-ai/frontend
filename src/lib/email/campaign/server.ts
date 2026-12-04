import "server-only";

import { authSecret } from "@/lib/auth/secret";
import { readAll } from "@/lib/admin/read-all";
import { siteConfig } from "@/lib/site";
import { supabase } from "@/lib/supabase";

import { emailSetup, fromAddress, type EmailSetup } from "../config";
import { sendBatchWithResend, sendWithResend, type BatchEmail } from "../resend";
import { sinkEmail } from "../sink";

import { assembleAudience, audienceLabel, parsePasted, pastedProblem, sampleOf, type Audience, type AudienceSpec, type Candidate } from "./audience";
import { fillGlobals, prepareTemplate, type TemplateParts } from "./render";
import { processChunk, type CampaignSender, type CampaignStore, type Claim, type ChunkReport } from "./sending";
import { unsubscribeToken, unsubscribeUrl } from "./unsubscribe";
import { firstNameOf } from "./variables";

/**
 * The database and Resend side of email campaigns (docs/admin.md, Emails):
 * templates, the audience read from the waitlist and the accounts, the
 * suppressions, starting a campaign, sending its next chunk, the postal
 * address setting, and the readers behind the Outbound view. Before
 * migration 20261211000000_admin_round runs, every reader says so
 * (`needsMigration`) and nothing writes.
 */

export const MISSING = new Set(["42P01", "PGRST202", "PGRST205", "42883"]);
export const NEEDS_MIGRATION = "Email campaigns need migration 20261211000000_admin_round.";

export class MigrationMissing extends Error {
  constructor() {
    super("migration missing");
  }
}

function check(error: { code?: string } | null, what: string): void {
  if (!error) return;
  if (MISSING.has(error.code ?? "")) throw new MigrationMissing();
  throw new Error(`${what}: ${error.code ?? "unknown"}`);
}

// Templates ----------------------------------------------------------------------

export interface TemplateRow {
  id: string;
  name: string;
  subject: string;
  preheader: string | null;
  html: string;
  text: string | null;
  createdAt: string;
  updatedAt: string;
}

type DbTemplate = { id: string; name: string; subject: string; preheader: string | null; html: string; text_body: string | null; created_at: string; updated_at: string };
const templateView = (r: DbTemplate): TemplateRow => ({ id: r.id, name: r.name, subject: r.subject, preheader: r.preheader, html: r.html, text: r.text_body, createdAt: r.created_at, updatedAt: r.updated_at });

export async function listTemplates(): Promise<TemplateRow[]> {
  const { data, error } = await supabase().from("email_templates").select("id, name, subject, preheader, html, text_body, created_at, updated_at").order("updated_at", { ascending: false }).limit(200);
  check(error, "templates");
  return ((data ?? []) as DbTemplate[]).map(templateView);
}

export async function getTemplate(id: string): Promise<TemplateRow | null> {
  const { data, error } = await supabase().from("email_templates").select("id, name, subject, preheader, html, text_body, created_at, updated_at").eq("id", id).maybeSingle<DbTemplate>();
  check(error, "template");
  return data ? templateView(data) : null;
}

export async function saveTemplate(t: { id: string | null; name: string; subject: string; preheader: string | null; html: string; text: string | null }): Promise<string> {
  const row = { name: t.name, subject: t.subject, preheader: t.preheader, html: t.html, text_body: t.text, updated_at: new Date().toISOString() };
  if (t.id) {
    const { data, error } = await supabase().from("email_templates").update(row).eq("id", t.id).select("id").maybeSingle<{ id: string }>();
    check(error, "template update");
    if (!data) throw new Error("template update: missing");
    return data.id;
  }
  const { data, error } = await supabase().from("email_templates").insert(row).select("id").single<{ id: string }>();
  check(error, "template insert");
  return data!.id;
}

export async function deleteTemplate(id: string): Promise<boolean> {
  const { data, error } = await supabase().from("email_templates").delete().eq("id", id).select("id");
  check(error, "template delete");
  return (data ?? []).length > 0;
}

// Settings ------------------------------------------------------------------------

export const POSTAL_KEY = "email.postal_address";

/** The postal address campaign emails carry, or "" when it is not set. */
export async function readPostalAddress(): Promise<string> {
  const { data, error } = await supabase().from("site_settings").select("value").eq("key", POSTAL_KEY).maybeSingle<{ value: { text?: unknown } }>();
  if (error) return "";
  return typeof data?.value?.text === "string" ? data.value.text : "";
}

export async function writePostalAddress(text: string): Promise<void> {
  const { error } = await supabase().from("site_settings").upsert({ key: POSTAL_KEY, value: { text }, updated_at: new Date().toISOString() }, { onConflict: "key" });
  check(error, "postal address");
}

// Audience ------------------------------------------------------------------------

const MAX_READ = 100_000;

async function suppressedSet(): Promise<Set<string>> {
  const rows = await readAll<{ email: string }>((a, b) => supabase().from("email_suppressions").select("email").order("email").range(a, b), 500_000).catch((e: Error) => {
    if (/42P01|PGRST205/.test(e.message)) throw new MigrationMissing();
    throw e;
  });
  return new Set(rows.map((r) => r.email));
}

type Profile = { id: string; email: string | null; username: string | null; display_name: string | null; status: string; plan_id: string };
const fromProfile = (p: Profile): Candidate => ({ email: p.email, userId: p.id, firstName: firstNameOf(p.display_name), username: p.username, suspended: p.status === "suspended" });

async function candidates(spec: AudienceSpec): Promise<{ list: Candidate[]; invalid: number }> {
  const db = supabase();
  switch (spec.kind) {
    case "waitlist": {
      type W = { id: number; email: string };
      const dev = spec.list === "all" || spec.list === "developers" ? readAll<W>((a, b) => db.from("developer_waitlist").select("id, email").order("id").range(a, b), MAX_READ) : Promise.resolve([] as W[]);
      const products = spec.list === "all" ? ["connect", "teams"] : spec.list === "connect" || spec.list === "teams" ? [spec.list] : [];
      const interest = products.length
        ? readAll<W>((a, b) => db.from("product_interest").select("id, email").in("product", products).order("id").range(a, b), MAX_READ)
        : Promise.resolve([] as W[]);
      const rows = [...(await dev), ...(await interest)];
      return { list: rows.map((r) => ({ email: r.email, userId: null, firstName: null, username: null })), invalid: 0 };
    }
    case "accounts": {
      const rows = await readAll<Profile>((a, b) => {
        let q = db.from("profiles").select("id, email, username, display_name, status, plan_id").order("id").range(a, b);
        if (spec.plan) q = q.eq("plan_id", spec.plan);
        if (spec.verifiedOnly) q = q.not("email", "is", null).not("email", "ilike", "%@users.coere.ai");
        return q;
      }, MAX_READ);
      return { list: rows.map(fromProfile), invalid: 0 };
    }
    case "invites": {
      const used = await readAll<{ user_id: string | null }>((a, b) => db.from("growth_invite_redemptions").select("user_id").order("id").range(a, b), MAX_READ).catch((e: Error) => {
        if (/42P01|PGRST205/.test(e.message)) return [];
        throw e;
      });
      const ids = [...new Set(used.map((u) => u.user_id).filter((x): x is string => !!x))];
      const out: Candidate[] = [];
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error } = await db.from("profiles").select("id, email, username, display_name, status, plan_id").in("id", ids.slice(i, i + 200));
        check(error, "invite people");
        out.push(...((data ?? []) as Profile[]).map(fromProfile));
      }
      return { list: out, invalid: 0 };
    }
    case "pasted": {
      const { emails, invalid } = parsePasted(spec.text);
      // A pasted address that has an account gets that account's name and username.
      const byEmail = new Map<string, Profile>();
      for (let i = 0; i < emails.length; i += 200) {
        const { data, error } = await db.from("profiles").select("id, email, username, display_name, status, plan_id").in("email", emails.slice(i, i + 200));
        check(error, "pasted people");
        for (const p of (data ?? []) as Profile[]) if (p.email) byEmail.set(p.email.toLowerCase(), p);
      }
      return {
        list: emails.map((email) => {
          const p = byEmail.get(email);
          return p ? { ...fromProfile(p), email } : { email, userId: null, firstName: null, username: null };
        }),
        invalid,
      };
    }
  }
}

export async function planNames(): Promise<Record<string, string>> {
  const { data } = await supabase().from("plans").select("id, name");
  return Object.fromEntries(((data ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
}

export async function buildAudience(spec: AudienceSpec): Promise<Audience & { label: string }> {
  // Every way in reads the audience through readAudience, which holds a pasted list to MAX_PASTED; this holds the rest.
  const tooMany = spec.kind === "pasted" ? pastedProblem(spec.text) : null;
  if (tooMany) throw new Error(tooMany);
  const [{ list, invalid }, suppressed, plans] = await Promise.all([candidates(spec), suppressedSet(), planNames()]);
  return { ...assembleAudience(list, suppressed, invalid), label: audienceLabel(spec, plans) };
}

export interface AudiencePreview {
  label: string;
  count: number;
  excluded: Audience["excluded"];
  excludedTotal: number;
  capped: boolean;
  sample: { email: string; firstName: string | null }[];
}

export async function previewAudience(spec: AudienceSpec): Promise<AudiencePreview> {
  const a = await buildAudience(spec);
  return { label: a.label, count: a.recipients.length, excluded: a.excluded, excludedTotal: a.excludedTotal, capped: a.capped, sample: sampleOf(a.recipients) };
}

// Sending ------------------------------------------------------------------------

/** The store email_campaign_claim, _mark and _release are. */
export function campaignStore(): CampaignStore {
  return {
    async claim(campaignId, limit, staleSeconds) {
      const { data, error } = await supabase().rpc("email_campaign_claim", { p_campaign: campaignId, p_limit: limit, p_stale_seconds: staleSeconds });
      check(error, "claim");
      return data as Claim;
    },
    async mark(campaignId, batchKey, results) {
      const { data, error } = await supabase().rpc("email_campaign_mark", { p_campaign: campaignId, p_batch_key: batchKey, p_results: results });
      check(error, "mark");
      return Number(data) || 0;
    },
    async release(campaignId, batchKey, err, maxAttempts) {
      const { data, error } = await supabase().rpc("email_campaign_release", { p_campaign: campaignId, p_batch_key: batchKey, p_error: err.slice(0, 200), p_max_attempts: maxAttempts });
      check(error, "release");
      return data === "failed" ? "failed" : "retry";
    },
  };
}

/** Resend, or the local sink on a developer's machine and in the screenshot runs. */
export function campaignSender(setup: EmailSetup): CampaignSender | null {
  if (setup.mode === "off") return null;
  if (setup.mode === "sink") {
    return {
      async batch(emails: BatchEmail[]) {
        for (const e of emails) await sinkEmail(e.to, "campaign", { subject: e.subject, html: e.html, text: e.text });
        return { ok: true, ids: emails.map(() => null) };
      },
      async single(e: BatchEmail) {
        await sinkEmail(e.to, "campaign", { subject: e.subject, html: e.html, text: e.text });
        return { ok: true, id: null };
      },
    };
  }
  return {
    batch: (emails, idempotencyKey) => sendBatchWithResend({ apiKey: setup.apiKey, from: setup.from, emails, idempotencyKey }),
    async single(e, idempotencyKey) {
      const r = await sendWithResend({ apiKey: setup.apiKey, from: setup.from, to: e.to, message: { subject: e.subject, html: e.html, text: e.text }, idempotencyKey, headers: e.headers });
      return r.ok ? { ok: true, id: r.id } : { ok: false, error: r.error, retry: r.status === 0 || r.status === 429 || r.status >= 500 };
    },
  };
}

export function siteUrl(): string {
  return siteConfig.url.replace(/\/$/, "");
}

export function globals(postal: string) {
  return { postal_address: postal, site_url: siteUrl(), year: String(new Date().getUTCFullYear()) };
}

export function unsubscribeFor(campaignId: string | null): ((email: string) => string) | null {
  const secret = authSecret();
  if (!secret) return null;
  return (email) => unsubscribeUrl(siteUrl(), unsubscribeToken(secret, email, campaignId));
}

/** The campaign's own copy, made when the send starts: cleaned, preheader and footer in, site wide values filled. */
export function campaignCopy(t: TemplateParts, postal: string): TemplateParts {
  return fillGlobals(prepareTemplate(t), globals(postal));
}

/** Makes the campaign and its rows, ready for the first chunk. Answers its id. */
export async function createCampaign(o: { templateId: string; name: string; copy: TemplateParts; spec: AudienceSpec; audience: Audience & { label: string }; from: string }): Promise<string> {
  const db = supabase();
  const { data, error } = await db
    .from("email_campaigns")
    .insert({
      template_id: o.templateId,
      name: o.name.slice(0, 80),
      subject: o.copy.subject,
      preheader: o.copy.preheader,
      html: o.copy.html,
      text_body: o.copy.text ?? "",
      audience: o.spec.kind === "pasted" ? { kind: "pasted" } : o.spec,
      audience_label: o.audience.label.slice(0, 200),
      from_address: fromAddress(o.from).slice(0, 254),
      recipients: o.audience.recipients.length,
      excluded: o.audience.excludedTotal,
      status: "paused",
    })
    .select("id")
    .single<{ id: string }>();
  check(error, "campaign");
  const id = data!.id;
  const rows = o.audience.recipients.map((r) => ({ campaign_id: id, email: r.email, user_id: r.userId, first_name: r.firstName?.slice(0, 80) ?? null, username: r.username?.slice(0, 40) ?? null }));
  for (let i = 0; i < rows.length; i += 1000) {
    const { error: e } = await db.from("email_campaign_recipients").insert(rows.slice(i, i + 1000));
    if (e) {
      await db.from("email_campaigns").delete().eq("id", id);
      check(e, "campaign recipients");
    }
  }
  // Sending only once every row is in, so a chunk never sees half a list.
  const { error: go } = await db.from("email_campaigns").update({ status: "sending", updated_at: new Date().toISOString() }).eq("id", id);
  check(go, "campaign start");
  return id;
}

export async function setCampaignStatus(id: string, status: "sending" | "paused" | "cancelled"): Promise<boolean> {
  const allowed = status === "sending" ? ["paused"] : status === "paused" ? ["sending"] : ["sending", "paused"];
  const { data, error } = await supabase()
    .from("email_campaigns")
    .update({ status, updated_at: new Date().toISOString(), ...(status === "cancelled" ? { finished_at: new Date().toISOString() } : {}) })
    .eq("id", id)
    .in("status", allowed)
    .select("id");
  check(error, "campaign status");
  return (data ?? []).length > 0;
}

/** Sends the campaign's next chunk. */
export async function sendChunk(campaignId: string): Promise<ChunkReport | { state: "not_set_up" }> {
  const setup = emailSetup();
  const sender = campaignSender(setup);
  const unsub = unsubscribeFor(campaignId);
  if (!sender || !unsub) return { state: "not_set_up" };
  const { data, error } = await supabase().from("email_campaigns").select("subject, preheader, html, text_body").eq("id", campaignId).maybeSingle<{ subject: string; preheader: string | null; html: string; text_body: string }>();
  check(error, "campaign read");
  if (!data) return { state: "missing", sent: 0, failed: 0, batches: 0 };
  const postal = await readPostalAddress();
  return processChunk({
    store: campaignStore(),
    sender,
    campaignId,
    content: { subject: data.subject, preheader: data.preheader, html: data.html, text: data.text_body },
    globals: globals(postal),
    unsubscribeUrlFor: unsub,
  });
}

// Readers --------------------------------------------------------------------------

export interface CampaignTotals {
  id: string;
  name: string;
  subject: string;
  audienceLabel: string;
  status: string;
  createdAt: string;
  finishedAt: string | null;
  recipients: number;
  excluded: number;
  queued: number;
  sending: number;
  sent: number;
  failed: number;
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  complained: number;
  unsubscribed: number;
}

type DbTotals = Record<string, string | number | null>;

const num = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));

export async function campaignTotals(id: string | null, limit = 20): Promise<CampaignTotals[]> {
  const { data, error } = await supabase().rpc("email_campaign_totals", { p_campaign: id, p_limit: limit });
  check(error, "campaign totals");
  return ((data ?? []) as DbTotals[]).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    subject: String(r.subject),
    audienceLabel: String(r.audience_label),
    status: String(r.status),
    createdAt: String(r.created_at),
    finishedAt: r.finished_at ? String(r.finished_at) : null,
    recipients: num(r.recipients),
    excluded: num(r.excluded),
    queued: num(r.queued),
    sending: num(r.sending),
    sent: num(r.sent),
    failed: num(r.failed),
    delivered: num(r.delivered),
    opened: num(r.opened),
    clicked: num(r.clicked),
    bounced: num(r.bounced),
    complained: num(r.complained),
    unsubscribed: num(r.unsubscribed),
  }));
}
