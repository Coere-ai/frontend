import type { EmailMessage } from "./templates";

/**
 * Resend's HTTP API with fetch, no SDK (docs/launch.md, Email). Pure apart
 * from the `fetch` it is handed, so the tests hand it a stand in. Never
 * throws; a failure is an answer. The API key never leaves the
 * Authorization header, and no answer or error carries a body Coere sent.
 */

const API = "https://api.resend.com";
const TIMEOUT_MS = 10_000;

export type Fetch = (input: string, init: RequestInit) => Promise<Response>;

export type SendAnswer = { ok: true; id: string | null } | { ok: false; status: number; error: string };

/** A short plain line from Resend's error body: its name, never anything more. */
function errorName(body: unknown, status: number): string {
  const name = typeof body === "object" && body !== null ? (body as { name?: unknown }).name : null;
  return typeof name === "string" && /^[a-z_]{1,60}$/.test(name) ? name : `http_${status}`;
}

export async function sendWithResend(
  o: { apiKey: string; from: string; to: string; message: EmailMessage; idempotencyKey?: string; headers?: Record<string, string> },
  fetchImpl: Fetch = fetch,
): Promise<SendAnswer> {
  try {
    const res = await fetchImpl(`${API}/emails`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${o.apiKey}`,
        "Content-Type": "application/json",
        ...(o.idempotencyKey ? { "Idempotency-Key": o.idempotencyKey } : {}),
      },
      body: JSON.stringify({ from: o.from, to: [o.to], subject: o.message.subject, text: o.message.text, html: o.message.html, ...(o.headers ? { headers: o.headers } : {}) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => null)) as { id?: unknown } | null;
    if (!res.ok) return { ok: false, status: res.status, error: errorName(body, res.status) };
    const id = typeof body?.id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(body.id) ? body.id : null;
    return { ok: true, id };
  } catch {
    return { ok: false, status: 0, error: "network" };
  }
}

/** One email of a batch: its own address, words and headers. */
export interface BatchEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
}

/**
 * The answer to a batch. `retry` says a later try of the same batch, with
 * the same key, may work (Resend busy, a timeout, the network); otherwise
 * Resend refused it as it is (a bad address, a bad sender).
 */
export type BatchAnswer = { ok: true; ids: (string | null)[] } | { ok: false; status: number; error: string; retry: boolean };

/** Most emails Resend takes in one batch. */
export const BATCH_MAX = 100;

const PROVIDER_ID = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * Up to 100 emails in one call to Resend's batch endpoint, from one sender.
 * The Idempotency-Key makes a second call with the same key and the same
 * emails answer the first call's ids without sending again, for 24 hours,
 * so a batch whose answer was lost is safe to send again. Never throws.
 */
export async function sendBatchWithResend(
  o: { apiKey: string; from: string; emails: readonly BatchEmail[]; idempotencyKey: string },
  fetchImpl: Fetch = fetch,
): Promise<BatchAnswer> {
  if (o.emails.length === 0 || o.emails.length > BATCH_MAX) return { ok: false, status: 0, error: "batch_size", retry: false };
  try {
    const res = await fetchImpl(`${API}/emails/batch`, {
      method: "POST",
      headers: { Authorization: `Bearer ${o.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": o.idempotencyKey },
      body: JSON.stringify(
        o.emails.map((e) => ({ from: o.from, to: [e.to], subject: e.subject, html: e.html, text: e.text, ...(e.headers ? { headers: e.headers } : {}) })),
      ),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => null)) as { data?: unknown; name?: unknown } | null;
    if (!res.ok) {
      const error = errorName(body, res.status);
      // 409 is either a first call with this key still running (try again) or the key reused for other emails (never works).
      const retry = res.status === 429 || res.status >= 500 || (res.status === 409 && error !== "invalid_idempotent_request");
      return { ok: false, status: res.status, error, retry };
    }
    const data = Array.isArray(body?.data) ? (body.data as Array<{ id?: unknown }>) : [];
    const ids = o.emails.map((_, i) => {
      const id = data[i]?.id;
      return typeof id === "string" && PROVIDER_ID.test(id) ? id : null;
    });
    return { ok: true, ids };
  } catch {
    return { ok: false, status: 0, error: "network", retry: true };
  }
}

export interface DomainStatus {
  name: string;
  status: string;
  region: string | null;
  createdAt: string | null;
}

export type DomainsAnswer = { ok: true; domains: DomainStatus[] } | { ok: false; reason: "send_only_key" | "failed" };

/** The sending domains and their verification status. A key that may only send cannot read them. */
export async function resendDomains(apiKey: string, fetchImpl: Fetch = fetch): Promise<DomainsAnswer> {
  try {
    const res = await fetchImpl(`${API}/domains`, { method: "GET", headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const body = (await res.json().catch(() => null)) as { data?: unknown; name?: unknown } | null;
    if (res.status === 401 || res.status === 403) return { ok: false, reason: errorName(body, res.status) === "restricted_api_key" ? "send_only_key" : "failed" };
    if (!res.ok || !Array.isArray(body?.data)) return { ok: false, reason: "failed" };
    const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);
    const domains = (body.data as Array<Record<string, unknown>>).slice(0, 50).map((d) => ({
      name: text(d.name, 253) ?? "",
      status: text(d.status, 40) ?? "unknown",
      region: text(d.region, 40),
      createdAt: text(d.created_at, 40),
    }));
    return { ok: true, domains };
  } catch {
    return { ok: false, reason: "failed" };
  }
}
