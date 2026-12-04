import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { accessApprovedEmail, accessDeclinedEmail, accessReceivedEmail, adminNoticeEmail, applicationReceivedEmail, escapeHtml } from "@/lib/email/classic";
import type { EmailKind, EmailMessage } from "@/lib/email/templates";
import type { LimitName } from "@/lib/security/limit-core";

import { cleanInput, optionalLink, readEmail } from "./fields";
import { readAccess, readApplication, readContact } from "./forms";
import { checkFormToken, makeFormToken, MAX_FORM_AGE_MS, MIN_FILL_MS } from "./guard";
import { checkResume, downloadName, RESUME_MAX_BYTES, resumePath, sniffResume } from "./resume";
import { submitAccess, submitApplication, submitContact, type SubmitDeps, type UploadedFile } from "./submit";

const SECRET = "a secret for the request form checks";
const T0 = 1_800_000_000_000;
const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const PDF = ascii("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");
const DOC = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]);
const DOCX = ascii("PK\u0003\u0004....[Content_Types].xml....word/document.xml....");
const XLSX = ascii("PK\u0003\u0004....[Content_Types].xml....xl/workbook.xml....");

const getter = (o: Record<string, unknown>) => (name: string) => o[name] ?? null;

describe("the fields", () => {
  it("trim, fold spaces and drop control characters", () => {
    assert.equal(cleanInput("  Maya \u0000 Collins\n"), "Maya Collins");
    assert.equal(cleanInput("one\r\ntwo\u0007", true), "one\ntwo");
    assert.equal(cleanInput(42), "");
  });

  it("read an email lowercase, or nothing", () => {
    assert.equal(readEmail(" Maya@Fernhill.CO "), "maya@fernhill.co");
    for (const bad of ["maya", "maya@", "@x.co", "a b@x.co", `${"a".repeat(250)}@x.co`, null]) assert.equal(readEmail(bad), null, String(bad));
  });

  it("read a link, adding https when it has no scheme, and refuse other schemes", () => {
    const e: Record<string, string> = {};
    assert.equal(optionalLink(e, "link", "linkedin.com/in/maya"), "https://linkedin.com/in/maya");
    assert.equal(optionalLink(e, "link", ""), null);
    assert.deepEqual(e, {});
    for (const bad of ["javascript:alert(1)", "ftp://x.co/a", "https://localhost", "https://user:pw@x.co"]) {
      const errors: Record<string, string> = {};
      optionalLink(errors, "link", bad);
      assert.equal(errors.link, "link", bad);
    }
  });
});

describe("the forms", () => {
  it("contact: names each missing or wrong field", () => {
    const r = readContact(getter({ name: " ", email: "nope", topic: "jobs", message: "" }));
    assert.equal(r.ok, false);
    assert.deepEqual(!r.ok && r.errors, { name: "required", email: "email", topic: "choice", message: "required" });
  });

  it("contact: caps every field", () => {
    const r = readContact(getter({ name: "M".repeat(101), email: "maya@fernhill.co", company: "C".repeat(121), topic: "sales", message: "x".repeat(5001) }));
    assert.deepEqual(!r.ok && r.errors, { name: "long", company: "long", message: "long" });
  });

  it("contact: reads a good one", () => {
    const r = readContact(getter({ name: "Maya Collins", email: "Maya@Fernhill.co", company: "", topic: "partnership", message: "Hello\nthere" }));
    assert.deepEqual(r, { ok: true, value: { name: "Maya Collins", email: "maya@fernhill.co", company: null, topic: "partnership", message: "Hello\nthere" } });
  });

  it("access: keeps the name to an invite's 60 characters", () => {
    assert.deepEqual(readAccess(getter({ name: "M".repeat(61), email: "maya@fernhill.co" })), { ok: false, errors: { name: "long" } });
    assert.equal(readAccess(getter({ name: "Maya", email: "maya@fernhill.co", useCase: "Client notes across AIs" })).ok, true);
  });

  it("application: needs a known role and consent", () => {
    const r = readApplication(getter({ role: "ceo", name: "Maya", email: "maya@fernhill.co" }));
    assert.deepEqual(!r.ok && r.errors, { role: "choice", consent: "consent" });
    assert.equal(readApplication(getter({ role: "marketing-officer", name: "Maya", email: "maya@fernhill.co", consent: "yes" })).ok, true);
  });
});

describe("the fill time token", () => {
  const token = makeFormToken(T0, SECRET);

  it("passes after the minimum time and within six hours", () => {
    assert.equal(checkFormToken(token, T0 + MIN_FILL_MS, SECRET), "ok");
    assert.equal(checkFormToken(token, T0 + MAX_FORM_AGE_MS, SECRET), "ok");
  });

  it("is too fast under three seconds", () => {
    assert.equal(checkFormToken(token, T0 + MIN_FILL_MS - 1, SECRET), "fast");
  });

  it("is stale when old, missing, forged, from the future or signed with another secret", () => {
    assert.equal(checkFormToken(token, T0 + MAX_FORM_AGE_MS + 1, SECRET), "stale");
    assert.equal(checkFormToken("", T0, SECRET), "stale");
    assert.equal(checkFormToken(null, T0, SECRET), "stale");
    assert.equal(checkFormToken(token, T0 - 1, SECRET), "stale");
    assert.equal(checkFormToken(token, T0 + 10_000, "another secret"), "stale");
    const [at, sig] = token.split(".");
    assert.equal(checkFormToken(`${(parseInt(at!, 36) - 60_000).toString(36)}.${sig}`, T0 + 10_000, SECRET), "stale");
  });
});

describe("the resume", () => {
  it("is told by its first bytes", () => {
    assert.equal(sniffResume(PDF), "pdf");
    assert.equal(sniffResume(DOC), "doc");
    assert.equal(sniffResume(DOCX), "docx");
    assert.equal(sniffResume(XLSX), null);
    assert.equal(sniffResume(ascii("<html><script>")), null);
    assert.equal(sniffResume(ascii("MZ\u0090\u0000")), null);
  });

  it("is refused when missing, too large or not a resume type", () => {
    assert.deepEqual(checkResume({ size: 0, declared: "", bytes: null }), { ok: false, error: "resume_missing" });
    assert.deepEqual(checkResume({ size: RESUME_MAX_BYTES + 1, declared: "application/pdf", bytes: PDF }), { ok: false, error: "resume_large" });
    assert.deepEqual(checkResume({ size: 10, declared: "application/pdf", bytes: ascii("not a pdf at all") }), { ok: false, error: "resume_type" });
  });

  it("trusts the bytes over the declared type, and refuses a declared type they contradict", () => {
    assert.deepEqual(checkResume({ size: PDF.length, declared: "", bytes: PDF }), { ok: true, kind: "pdf", mime: "application/pdf", bytes: PDF.length });
    assert.equal(checkResume({ size: DOC.length, declared: "application/octet-stream", bytes: DOC }).ok, true);
    assert.deepEqual(checkResume({ size: PDF.length, declared: "application/msword", bytes: PDF }), { ok: false, error: "resume_type" });
    assert.deepEqual(checkResume({ size: PDF.length, declared: "text/html", bytes: PDF }), { ok: false, error: "resume_type" });
  });

  it("is stored under a random name, and downloaded under a safe one", () => {
    assert.equal(resumePath("0123456789abcdef0123456789abcdef", "docx"), "0123456789abcdef0123456789abcdef.docx");
    assert.throws(() => resumePath("../../etc/passwd", "pdf"));
    assert.equal(downloadName("Maya Collins", "x.pdf"), "Maya-Collins-resume.pdf");
    assert.equal(downloadName("../\"evil\"\r\n", "x.doc"), "evil-resume.doc");
  });
});

describe("the classic emails", () => {
  const LINK = "https://www.coere.ai/welcome/AbCdEfGhIjKlMnOpQrStUv";

  it("approval: says it is approved, welcomes to Premium, one Get started button to the invite", () => {
    const m = accessApprovedEmail(LINK);
    assert.equal(m.subject, "Your access to Coere is approved");
    assert.match(m.html, /Your access is approved/);
    assert.match(m.html, /Welcome to Coere Premium\./);
    assert.equal((m.html.match(/<a href="https:\/\/www\.coere\.ai\/welcome\//g) ?? []).length, 1);
    assert.match(m.html, />Get started</);
    assert.match(m.html, /max-width:600px/);
    assert.match(m.text, /Get started: https:\/\/www\.coere\.ai\/welcome\/AbCdEfGhIjKlMnOpQrStUv/);
  });

  it("approval: refuses anything but an invite link", () => {
    for (const bad of ["https://evil.example/welcome/AbCdEfGhIjKlMnOpQrStUv", "javascript:alert(1)", `${LINK}"><script>`]) assert.throws(() => accessApprovedEmail(bad), bad);
  });

  it("use none of the words or dashes the site avoids", () => {
    for (const m of [accessApprovedEmail(LINK), accessReceivedEmail(), accessDeclinedEmail(), applicationReceivedEmail("Marketing Officer")]) {
      for (const t of [m.subject, m.text]) assert.doesNotMatch(t, /\btest\b|\bfake\b|\bdemo\b|\bexample\b|—|–/i);
    }
  });

  it("escape what a person typed in the admin notice", () => {
    const m = adminNoticeEmail({ what: "contact request", lines: ['<img src=x onerror="alert(1)">'], path: "/admin/inbox" });
    assert.doesNotMatch(m.html, /<img src=x/);
    assert.match(m.html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
    assert.equal(escapeHtml(`a&<>"'`), "a&amp;&lt;&gt;&quot;&#39;");
  });

  it("careers: takes only a plain role title", () => {
    assert.throws(() => applicationReceivedEmail("<b>x</b>"));
  });
});

// The submit paths, with stand ins -------------------------------------------------------

type Sent = { kind: EmailKind; to: string; message: EmailMessage };

function world(o: { limit?: boolean; write?: "ok" | "failed"; access?: "added" | "exists" | "failed"; admin?: string | null } = {}) {
  const sent: Sent[] = [];
  const hits: Array<[LimitName, string]> = [];
  const rows: Record<string, unknown[]> = { contact: [], access: [], applications: [], uploads: [], removed: [] };
  const deps: SubmitDeps = {
    now: () => T0 + 5_000,
    secret: SECRET,
    ipSubject: "ip:203.0.113.0",
    ipHash: "0123456789abcdef",
    limit: async (name, subject) => {
      hits.push([name, subject]);
      return o.limit ?? true;
    },
    insertContact: async (r) => (rows.contact.push(r), o.write ?? "ok"),
    addAccess: async (r) => (rows.access.push(r), o.access ?? "added"),
    upload: async (path, bytes, mime) => (rows.uploads.push({ path, size: bytes.length, mime }), o.write ?? "ok"),
    removeUpload: async (path) => void rows.removed.push(path),
    insertApplication: async (r) => (rows.applications.push(r), o.write ?? "ok"),
    send: (kind, to, message) => void sent.push({ kind, to, message }),
    adminEmail: o.admin === undefined ? null : o.admin,
    randomHex: () => "abcdefabcdefabcdefabcdefabcdef12",
  };
  return { deps, sent, hits, rows };
}

const token = makeFormToken(T0, SECRET);
const contactForm = (extra: Record<string, unknown> = {}) => getter({ name: "Maya Collins", email: "maya@fernhill.co", topic: "sales", message: "We would like a pilot.", started: token, ...extra });
const file = (bytes: Uint8Array, type = "application/pdf", size = bytes.length): UploadedFile & { reads: number } => {
  const f = { size, type, reads: 0, bytes: async () => (f.reads++, bytes) };
  return f;
};

describe("submitting the contact form", () => {
  it("stores a good one, with the address hash, and counts both limits", async () => {
    const w = world();
    assert.deepEqual(await submitContact(w.deps, contactForm()), { status: "sent" });
    assert.equal(w.rows.contact.length, 1);
    assert.equal((w.rows.contact[0] as { ipHash: string }).ipHash, "0123456789abcdef");
    assert.deepEqual(w.hits, [["contact.ip", "ip:203.0.113.0"], ["request.email", "email:maya@fernhill.co"]]);
    assert.equal(w.sent.length, 0, "no admin notice without ADMIN_NOTIFY_EMAIL");
  });

  it("answers a bot that fills the honeypot as sent, and stores and counts nothing", async () => {
    const w = world();
    assert.deepEqual(await submitContact(w.deps, contactForm({ website: "https://spam.example" })), { status: "sent" });
    assert.equal(w.rows.contact.length + w.hits.length + w.sent.length, 0);
  });

  it("refuses a send too fast, or with no token, before any limit", async () => {
    const w = world();
    const fast = makeFormToken(T0 + 4_000, SECRET);
    assert.deepEqual(await submitContact(w.deps, contactForm({ started: fast })), { status: "refused", errors: {}, problem: "fast" });
    assert.deepEqual(await submitContact(w.deps, contactForm({ started: "" })), { status: "refused", errors: {}, problem: "stale" });
    assert.equal(w.hits.length + w.rows.contact.length, 0);
  });

  it("refuses past the limit, and stores nothing", async () => {
    const w = world({ limit: false });
    assert.deepEqual(await submitContact(w.deps, contactForm()), { status: "refused", errors: {}, problem: "too_many" });
    assert.equal(w.rows.contact.length, 0);
  });

  it("answers field errors without spending the limit", async () => {
    const w = world();
    const r = await submitContact(w.deps, contactForm({ email: "nope" }));
    assert.deepEqual(r, { status: "refused", errors: { email: "email" }, problem: null });
    assert.equal(w.hits.length, 0);
  });

  it("says when it could not store", async () => {
    assert.deepEqual(await submitContact(world({ write: "failed" }).deps, contactForm()), { status: "refused", errors: {}, problem: "unavailable" });
  });

  it("sends the admin a notice when one is configured", async () => {
    const w = world({ admin: "team@coere.ai" });
    await submitContact(w.deps, contactForm());
    assert.equal(w.sent.length, 1);
    assert.equal(w.sent[0]!.kind, "admin_notice");
    assert.equal(w.sent[0]!.to, "team@coere.ai");
  });
});

describe("submitting Request access", () => {
  const form = (extra: Record<string, unknown> = {}) => getter({ name: "Maya Collins", email: "maya@fernhill.co", company: "Fernhill Creative", started: token, ...extra });

  it("sends the thank you once, to the address that asked, with no typed words in it", async () => {
    const w = world();
    assert.deepEqual(await submitAccess(w.deps, form({ name: "Click https://spam.example" })), { status: "sent" });
    assert.deepEqual(w.sent.map((s) => [s.kind, s.to]), [["access_received", "maya@fernhill.co"]]);
    assert.doesNotMatch(w.sent[0]!.message.html + w.sent[0]!.message.text, /spam\.example|Fernhill/);
  });

  it("answers a repeat the same, and sends nothing", async () => {
    const w = world({ access: "exists" });
    assert.deepEqual(await submitAccess(w.deps, form()), { status: "sent" });
    assert.equal(w.sent.length, 0);
  });

  it("is guarded like the contact form", async () => {
    assert.deepEqual(await submitAccess(world().deps, form({ website: "x" })), { status: "sent" });
    assert.deepEqual(await submitAccess(world({ limit: false }).deps, form()), { status: "refused", errors: {}, problem: "too_many" });
    assert.deepEqual(await submitAccess(world().deps, form({ started: makeFormToken(T0 + 4_000, SECRET) })), { status: "refused", errors: {}, problem: "fast" });
    assert.deepEqual(await submitAccess(world({ access: "failed" }).deps, form()), { status: "refused", errors: {}, problem: "unavailable" });
  });
});

describe("submitting an application", () => {
  const form = (extra: Record<string, unknown> = {}) => getter({ role: "software-engineer-intern", name: "Maya Collins", email: "maya@fernhill.co", consent: "yes", started: token, ...extra });

  it("uploads under a random name with the type from the bytes, then stores the row and thanks them", async () => {
    const w = world();
    assert.deepEqual(await submitApplication(w.deps, form(), file(DOCX, "")), { status: "sent" });
    assert.deepEqual(w.rows.uploads, [{ path: "abcdefabcdefabcdefabcdefabcdef12.docx", size: DOCX.length, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }]);
    const row = w.rows.applications[0] as { path: string; mime: string };
    assert.equal(row.path, "abcdefabcdefabcdefabcdefabcdef12.docx");
    assert.deepEqual(w.sent.map((s) => s.kind), ["application_received"]);
    assert.match(w.sent[0]!.message.text, /Software Engineer Intern/);
  });

  it("never reads a file over the cap", async () => {
    const w = world();
    const big = file(PDF, "application/pdf", RESUME_MAX_BYTES + 1);
    const r = await submitApplication(w.deps, form(), big);
    assert.deepEqual(r, { status: "refused", errors: { resume: "resume_large" }, problem: null });
    assert.equal(big.reads, 0);
    assert.equal(w.rows.uploads.length, 0);
  });

  it("refuses a file that is not a resume, and a missing one, with the other field errors", async () => {
    const w = world();
    assert.deepEqual(await submitApplication(w.deps, form({ consent: null }), file(XLSX, "")), { status: "refused", errors: { consent: "consent", resume: "resume_type" }, problem: null });
    assert.deepEqual(await submitApplication(w.deps, form(), null), { status: "refused", errors: { resume: "resume_missing" }, problem: null });
    assert.equal(w.hits.length + w.rows.uploads.length, 0);
  });

  it("removes the upload when the row cannot be stored", async () => {
    const w = world();
    w.deps.insertApplication = async () => "failed";
    assert.deepEqual(await submitApplication(w.deps, form(), file(PDF)), { status: "refused", errors: {}, problem: "unavailable" });
    assert.deepEqual(w.rows.removed, ["abcdefabcdefabcdefabcdefabcdef12.pdf"]);
    assert.equal(w.sent.length, 0);
  });

  it("is guarded like the others", async () => {
    assert.deepEqual(await submitApplication(world().deps, form({ website: "x" }), file(PDF)), { status: "sent" });
    assert.deepEqual(await submitApplication(world({ limit: false }).deps, form(), file(PDF)), { status: "refused", errors: {}, problem: "too_many" });
    const w = world();
    await submitApplication(w.deps, form(), file(PDF));
    assert.equal(w.hits[0]![0], "apply.ip");
  });
});

describe("the upkeep's resume list", () => {
  it("passes on only names the server makes, once each, at most 200", async () => {
    const { orphanResumes } = await import("./upkeep");
    const good = "0123456789abcdef0123456789abcdef.pdf";
    assert.deepEqual(orphanResumes({ due: true, orphans: [good, good, "../memory/x.coere", "someone/memory.coere", 3] }), [good]);
    assert.deepEqual(orphanResumes({ due: false }), []);
    assert.deepEqual(orphanResumes(null), []);
    const many = Array.from({ length: 250 }, (_, i) => `${i.toString(16).padStart(32, "0")}.doc`);
    assert.equal(orphanResumes({ orphans: many }).length, 200);
  });
});
