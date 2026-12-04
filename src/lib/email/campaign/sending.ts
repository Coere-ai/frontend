import type { BatchAnswer, BatchEmail } from "../resend";

import { renderFor, type TemplateParts } from "./render";
import { listUnsubscribeHeaders } from "./unsubscribe";
import type { VariableValues } from "./variables";

/**
 * Sends a campaign a chunk at a time (docs/admin.md, Emails). One call
 * sends at most a few batches of up to 100 and stops well inside a Vercel
 * function's time; the admin page calls again while addresses are left,
 * and shows the progress. Everything it touches is handed in, so the tests
 * drive it with a stand in for the database and for Resend.
 *
 * Why a retry never sends twice:
 *  - the database gives out a batch once (email_campaign_claim), and gives
 *    the same rows back, with the same key, only when the request holding
 *    them died or gave them back;
 *  - each batch goes to Resend with an Idempotency-Key made of the campaign
 *    and the batch key, and Resend answers a repeat of it with the first
 *    answer for 24 hours, without sending;
 *  - the emails of a batch are rendered from the campaign's own copy of the
 *    template, so a repeat is byte for byte the same;
 *  - marking only moves rows still in that batch (email_campaign_mark), so
 *    a second mark changes nothing.
 * When Resend refuses a whole batch for one bad address, each email goes on
 * its own with a key of its own, so one bad address fails alone.
 */

export interface ClaimedRow {
  id: number;
  email: string;
  first_name: string | null;
  username: string | null;
  user_id: string | null;
}

export type Claim = { state: "batch"; batch_key: string; rows: ClaimedRow[] } | { state: "busy" | "done" | "paused" | "cancelled" | "missing" };

export interface MarkResult {
  id: number;
  provider_id?: string | null;
  error?: string;
}

export interface CampaignStore {
  claim(campaignId: string, limit: number, staleSeconds: number): Promise<Claim>;
  mark(campaignId: string, batchKey: string, results: MarkResult[]): Promise<number>;
  release(campaignId: string, batchKey: string, error: string, maxAttempts: number): Promise<"retry" | "failed">;
}

export type SingleAnswer = { ok: true; id: string | null } | { ok: false; error: string; retry: boolean };

export interface CampaignSender {
  batch(emails: BatchEmail[], idempotencyKey: string): Promise<BatchAnswer>;
  single(email: BatchEmail, idempotencyKey: string): Promise<SingleAnswer>;
}

export interface ChunkOptions {
  store: CampaignStore;
  sender: CampaignSender;
  campaignId: string;
  /** The campaign's own copy, with the site wide values (postal address, year) already filled. */
  content: TemplateParts;
  /** The site wide values, for any the copy still holds. */
  globals: Pick<VariableValues, "postal_address" | "site_url" | "year">;
  unsubscribeUrlFor: (email: string) => string;
  batchSize?: number;
  maxBatches?: number;
  /** Stop taking new batches after this long. */
  budgetMs?: number;
  /** Space between calls, inside Resend's rate limit (2 a second by default). */
  gapMs?: number;
  staleSeconds?: number;
  maxAttempts?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface ChunkReport {
  /** What the campaign is doing now: sending (call again), busy (another call holds a batch), waiting (Resend asked for a pause), or it stopped. */
  state: "sending" | "busy" | "waiting" | "done" | "paused" | "cancelled" | "missing";
  sent: number;
  failed: number;
  batches: number;
}

const KEY_SAFE = /[^A-Za-z0-9_\-/.]/g;

/** The Idempotency-Key for one batch, or one address of it. */
export function batchKeyFor(campaignId: string, batchKey: string, rowId?: number): string {
  return `coere-campaign/${campaignId}/${batchKey}${rowId === undefined ? "" : `/${rowId}`}`.replace(KEY_SAFE, "");
}

/** One person's email, ready for Resend. */
export function emailFor(o: Pick<ChunkOptions, "content" | "globals" | "unsubscribeUrlFor">, row: ClaimedRow): BatchEmail {
  const url = o.unsubscribeUrlFor(row.email);
  const values: VariableValues = { ...o.globals, first_name: row.first_name ?? "", username: row.username ?? "", email: row.email, unsubscribe_url: url };
  const r = renderFor(o.content, values);
  return { to: row.email, subject: r.subject, html: r.html, text: r.text, headers: listUnsubscribeHeaders(url) };
}

export async function processChunk(o: ChunkOptions): Promise<ChunkReport> {
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const started = now();
  const budget = o.budgetMs ?? 7000;
  const gap = o.gapMs ?? 600;
  const maxBatches = o.maxBatches ?? 3;
  const report: ChunkReport = { state: "sending", sent: 0, failed: 0, batches: 0 };

  for (let n = 0; n < maxBatches; n += 1) {
    if (n > 0) {
      if (now() - started > budget) break;
      await sleep(gap);
    }
    const claim = await o.store.claim(o.campaignId, o.batchSize ?? 100, o.staleSeconds ?? 120);
    if (claim.state !== "batch") {
      report.state = claim.state;
      return report;
    }
    if (claim.rows.length === 0) continue;
    report.batches += 1;
    const emails = claim.rows.map((row) => emailFor(o, row));
    const key = batchKeyFor(o.campaignId, claim.batch_key);
    const answer = await o.sender.batch(emails, key);

    if (answer.ok) {
      const results = claim.rows.map((row, i) => ({ id: row.id, provider_id: answer.ids[i] ?? null }));
      report.sent += await o.store.mark(o.campaignId, claim.batch_key, results);
      continue;
    }
    if (answer.retry) {
      const r = await o.store.release(o.campaignId, claim.batch_key, answer.error, o.maxAttempts ?? 5);
      if (r === "failed") report.failed += claim.rows.length;
      report.state = r === "failed" ? "sending" : "waiting";
      if (r === "retry") return report;
      continue;
    }

    // Refused as it is: each email on its own, so one bad address fails alone.
    const results: MarkResult[] = [];
    let passing: string | null = null;
    for (let i = 0; i < claim.rows.length; i += 1) {
      const row = claim.rows[i]!;
      if (i > 0) await sleep(gap);
      const one = await o.sender.single(emails[i]!, batchKeyFor(o.campaignId, claim.batch_key, row.id));
      if (one.ok) results.push({ id: row.id, provider_id: one.id });
      else if (one.retry) passing = one.error;
      else results.push({ id: row.id, error: one.error });
      if (passing) break;
    }
    const moved = await o.store.mark(o.campaignId, claim.batch_key, results);
    report.sent += results.filter((r) => !r.error).length;
    report.failed += results.filter((r) => r.error).length;
    if (moved < claim.rows.length && passing) {
      await o.store.release(o.campaignId, claim.batch_key, passing, o.maxAttempts ?? 5);
      report.state = "waiting";
      return report;
    }
  }
  return report;
}
