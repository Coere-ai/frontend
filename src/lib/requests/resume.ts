/**
 * The checks on an uploaded resume. Pure, so the tests pin each one. The
 * file's own first bytes say what it is; the name and type the person's
 * browser sent are never trusted, beyond refusing a file whose declared
 * type is a resume type that its bytes contradict.
 *
 * 4 MB, not 5: the file goes through the server, and a Vercel function
 * takes at most 4.5 MB in one request, form fields included
 * (docs/decisions.md).
 */

export const RESUME_MAX_BYTES = 4 * 1024 * 1024;

export type ResumeKind = "pdf" | "doc" | "docx";

export const RESUME_MIME: Record<ResumeKind, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** What the file picker offers. The server decides again from the bytes. */
export const RESUME_ACCEPT = ".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const startsWith = (bytes: Uint8Array, sig: readonly number[]) => sig.every((b, i) => bytes[i] === b);

/** True when the ASCII text appears in the bytes. ZIP keeps each entry's name in plain text. */
function contains(bytes: Uint8Array, text: string): boolean {
  const needle = Array.from(text, (c) => c.charCodeAt(0));
  outer: for (let i = 0; i <= bytes.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (bytes[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]; // Word 97 to 2003
const ZIP = [0x50, 0x4b, 0x03, 0x04]; // PK..

/**
 * What the bytes are: a PDF, a Word 97 to 2003 file (OLE), or a Word file
 * (a ZIP with [Content_Types].xml and word/document.xml). Null for
 * anything else, a spreadsheet or a plain ZIP included.
 */
export function sniffResume(bytes: Uint8Array): ResumeKind | null {
  if (startsWith(bytes, PDF)) return "pdf";
  if (startsWith(bytes, OLE)) return "doc";
  if (startsWith(bytes, ZIP) && contains(bytes, "[Content_Types].xml") && contains(bytes, "word/document.xml")) return "docx";
  return null;
}

export type ResumeCheck = { ok: true; kind: ResumeKind; mime: string; bytes: number } | { ok: false; error: "resume_missing" | "resume_large" | "resume_type" };

/** The declared types a browser may send for a resume; anything else is refused. */
const DECLARED_OK = new Set(["", "application/octet-stream", ...Object.values(RESUME_MIME)]);

/**
 * Checks a file's size first (before reading it), then its bytes. `declared`
 * is the browser's type, used only to refuse a mismatch.
 */
export function checkResume(file: { size: number; declared: string; bytes: Uint8Array | null }): ResumeCheck {
  if (!file.size) return { ok: false, error: "resume_missing" };
  if (file.size > RESUME_MAX_BYTES) return { ok: false, error: "resume_large" };
  if (!file.bytes || file.bytes.length === 0) return { ok: false, error: "resume_missing" };
  if (file.bytes.length > RESUME_MAX_BYTES) return { ok: false, error: "resume_large" };
  const kind = sniffResume(file.bytes);
  if (!kind) return { ok: false, error: "resume_type" };
  const declared = file.declared.toLowerCase().split(";")[0]!.trim();
  if (!DECLARED_OK.has(declared)) return { ok: false, error: "resume_type" };
  if (declared && declared !== "application/octet-stream" && declared !== RESUME_MIME[kind]) return { ok: false, error: "resume_type" };
  return { ok: true, kind, mime: RESUME_MIME[kind], bytes: file.bytes.length };
}

/** The object's name in the bucket: a random id and the type found, never the uploaded name. */
export function resumePath(randomHex: string, kind: ResumeKind): string {
  if (!/^[0-9a-f]{32}$/.test(randomHex)) throw new Error("a resume id is 32 hex characters");
  return `${randomHex}.${kind}`;
}

/** The file name an admin's download gets: the applicant's name, made safe, and the type. */
export function downloadName(name: string, path: string): string {
  const ext = /\.(pdf|docx?)$/.exec(path)?.[1] ?? "pdf";
  const base = name
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 60);
  return `${base || "applicant"}-resume.${ext}`;
}
