/**
 * What each public request form does once it arrives, with the database,
 * the bucket, the limiter and the email handed in (store.ts gives the real
 * ones), so the tests drive every guard and every path with stand ins.
 *
 * The order is the same for all three: the honeypot (a bot is answered as
 * if sent, and nothing happens), the fields, the signed fill time, then the
 * limits, then the write. A field error costs no limit, so a person fixing
 * a typo is never locked out.
 */

import type { LimitName } from "@/lib/security/limit-core";
import { roleBySlug } from "@/site/content/roles";
import { accessReceivedEmail, adminNoticeEmail, applicationReceivedEmail } from "@/lib/email/classic";
import type { EmailKind, EmailMessage } from "@/lib/email/templates";

import { HONEYPOT_FIELD, TOKEN_FIELD, type FieldError, type FormAnswer, type FormProblem } from "./fields";
import { APPLICATION_KEEP_MONTHS, readAccess, readApplication, readContact, type AccessField, type AccessRequest, type Application, type ApplicationField, type ContactField, type ContactRequest } from "./forms";
import { checkFormToken, honeypotFilled } from "./guard";
import { checkResume, RESUME_MAX_BYTES, resumePath } from "./resume";

export type Write = "ok" | "failed";

export interface SubmitDeps {
  now(): number;
  secret: string;
  /** The caller's limiter subject (ipSubject) and its keyed hash for the row. */
  ipSubject: string;
  ipHash: string | null;
  /** Counts one hit; true when allowed. */
  limit(name: LimitName, subject: string): Promise<boolean>;
  insertContact(row: ContactRequest & { ipHash: string | null }): Promise<Write>;
  addAccess(row: AccessRequest & { ipHash: string | null }): Promise<"added" | "exists" | "failed">;
  upload(path: string, bytes: Uint8Array, mime: string): Promise<Write>;
  removeUpload(path: string): Promise<void>;
  insertApplication(row: Application & { path: string; mime: string; bytes: number; ipHash: string | null }): Promise<Write>;
  /** Sends and logs one email; never throws. May run after the answer. */
  send(kind: EmailKind, to: string, message: EmailMessage): void;
  /** ADMIN_NOTIFY_EMAIL, or null when unset (no notice). */
  adminEmail: string | null;
  randomHex(): string;
}

type Get = (name: string) => unknown;

const refused = <F extends string>(errors: Partial<Record<F, FieldError>>, problem: FormProblem | null = null): FormAnswer<F> => ({
  status: "refused",
  errors,
  problem,
});
const SENT = { status: "sent" } as const;

/** The guards after the fields: the signed fill time, then the address's and the email's limits. */
async function pass<F extends string>(deps: SubmitDeps, get: Get, bucket: LimitName, email: string): Promise<FormAnswer<F> | null> {
  const token = checkFormToken(get(TOKEN_FIELD), deps.now(), deps.secret);
  if (token !== "ok") return refused<F>({}, token);
  // Both are counted, so a refused try still uses up the other's budget.
  const [byAddress, byEmail] = await Promise.all([deps.limit(bucket, deps.ipSubject), deps.limit("request.email", `email:${email}`)]);
  if (!byAddress || !byEmail) return refused<F>({}, "too_many");
  return null;
}

function notify(deps: SubmitDeps, what: string, lines: string[], path: string): void {
  if (!deps.adminEmail) return;
  deps.send("admin_notice", deps.adminEmail, adminNoticeEmail({ what, lines, path }));
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 3)}...` : text);

export async function submitContact(deps: SubmitDeps, get: Get): Promise<FormAnswer<ContactField>> {
  if (honeypotFilled(get(HONEYPOT_FIELD))) return SENT;
  const read = readContact(get);
  if (!read.ok) return refused(read.errors);
  const stop = await pass<ContactField>(deps, get, "contact.ip", read.value.email);
  if (stop) return stop;
  if ((await deps.insertContact({ ...read.value, ipHash: deps.ipHash })) !== "ok") return refused({}, "unavailable");
  const r = read.value;
  notify(deps, "contact request", [`From ${r.name} (${r.email})${r.company ? `, ${r.company}` : ""}.`, `Topic: ${r.topic}.`, clip(r.message, 600)], "/admin/inbox");
  return SENT;
}

export async function submitAccess(deps: SubmitDeps, get: Get): Promise<FormAnswer<AccessField>> {
  if (honeypotFilled(get(HONEYPOT_FIELD))) return SENT;
  const read = readAccess(get);
  if (!read.ok) return refused(read.errors);
  const stop = await pass<AccessField>(deps, get, "access.ip", read.value.email);
  if (stop) return stop;
  const added = await deps.addAccess({ ...read.value, ipHash: deps.ipHash });
  if (added === "failed") return refused({}, "unavailable");
  // A second request from the same address is answered the same, and sends nothing.
  if (added === "added") {
    const r = read.value;
    deps.send("access_received", r.email, accessReceivedEmail());
    notify(deps, "access request", [`From ${r.name} (${r.email})${r.company ? `, ${r.company}` : ""}.`, ...(r.useCase ? [clip(r.useCase, 600)] : [])], "/admin/access");
  }
  return SENT;
}

export interface UploadedFile {
  size: number;
  type: string;
  /** Reads the bytes; called only once the size is known to fit. */
  bytes(): Promise<Uint8Array>;
}

export async function submitApplication(deps: SubmitDeps, get: Get, file: UploadedFile | null): Promise<FormAnswer<ApplicationField>> {
  if (honeypotFilled(get(HONEYPOT_FIELD))) return SENT;
  const read = readApplication(get);
  const errors: Partial<Record<ApplicationField, FieldError>> = read.ok ? {} : { ...read.errors };
  // The size before the bytes, so a large file is never read.
  const bytes = file && file.size > 0 && file.size <= RESUME_MAX_BYTES ? await file.bytes() : null;
  const resume = checkResume({ size: file?.size ?? 0, declared: file?.type ?? "", bytes });
  if (!resume.ok) errors.resume = resume.error;
  if (!read.ok || !resume.ok || !bytes) return refused(errors);
  const stop = await pass<ApplicationField>(deps, get, "apply.ip", read.value.email);
  if (stop) return stop;

  const path = resumePath(deps.randomHex(), resume.kind);
  if ((await deps.upload(path, bytes, resume.mime)) !== "ok") return refused({}, "unavailable");
  const saved = await deps.insertApplication({ ...read.value, path, mime: resume.mime, bytes: resume.bytes, ipHash: deps.ipHash });
  if (saved !== "ok") {
    await deps.removeUpload(path);
    return refused({}, "unavailable");
  }
  const title = roleBySlug(read.value.role)?.title ?? "team member";
  deps.send("application_received", read.value.email, applicationReceivedEmail(title, APPLICATION_KEEP_MONTHS));
  notify(deps, "job application", [`${read.value.name} (${read.value.email}) applied to be ${title}.`, ...(read.value.link ? [read.value.link] : [])], "/admin/hiring");
  return SENT;
}
