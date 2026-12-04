import { unknownVariables } from "./render";

/**
 * A template from untrusted input (the editor, the assistant), checked to
 * the database's own limits, with plain words for what is wrong. Pure.
 */

export interface TemplateInput {
  id: string | null;
  name: string;
  subject: string;
  preheader: string | null;
  html: string;
  text: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const oneLine = (v: unknown) => str(v).replace(/[\r\n\t]+/g, " ").trim();

export function readTemplateInput(raw: unknown): { ok: true; value: TemplateInput } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "Nothing to save." };
  const r = raw as Record<string, unknown>;
  const name = oneLine(r.name);
  const subject = oneLine(r.subject);
  const preheader = oneLine(r.preheader);
  const html = str(r.html);
  const text = str(r.text).trim();
  if (!name) return { ok: false, error: "Give the template a name." };
  if (name.length > 80) return { ok: false, error: "Keep the name under 80 characters." };
  if (!subject) return { ok: false, error: "Write a subject." };
  if (subject.length > 200) return { ok: false, error: "Keep the subject under 200 characters." };
  if (preheader.length > 200) return { ok: false, error: "Keep the preheader under 200 characters." };
  if (!html.trim()) return { ok: false, error: "Write or paste the HTML." };
  if (html.length > 200_000) return { ok: false, error: "The HTML is over 200 KB. Most mail apps cut an email off past about 100 KB." };
  if (text.length > 100_000) return { ok: false, error: "The plain text is over 100 KB." };
  const unknown = unknownVariables(subject, preheader, html, text);
  if (unknown.length) return { ok: false, error: `Coere does not know ${unknown.map((u) => `{{${u}}}`).join(", ")}. The list of variables is beside the editor.` };
  const id = typeof r.id === "string" && UUID.test(r.id) ? r.id.toLowerCase() : null;
  return { ok: true, value: { id, name, subject, preheader: preheader || null, html, text: text || null } };
}
