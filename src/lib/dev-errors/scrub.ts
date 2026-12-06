/**
 * The scrub every browser error goes through twice: in the page before it
 * is sent (reporter.ts) and again on the server before it is stored
 * (ingest.ts), so a page that sends more than it should still stores
 * nothing it should not (docs/security.md 17). Pure and client safe.
 *
 * What goes: a URL's query and hash, emails, uuids and other ids in a
 * path, runs of six or more digits, anything shaped like a key or a token,
 * and a long quoted string (which could be text a person typed). Then the
 * message is cut to 300 characters and the stack to 8 frames of at most
 * 1,500 characters.
 */

export const MAX_MESSAGE = 300;
export const MAX_STACK = 1500;
export const MAX_FRAMES = 8;
export const MAX_PAGE = 120;

export type ErrorKind = "error" | "rejection" | "warning";
export const ERROR_KINDS: readonly ErrorKind[] = ["error", "rejection", "warning"];

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Known key shapes first (Coere's device token, Anthropic and OpenAI keys, JWTs, bearer headers), then any long mix of letters and digits.
const KEYS: readonly RegExp[] = [
  /\bcoere_[a-z]+_[A-Za-z0-9_-]{16,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+)?/g,
  /\b(?:Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b(?=[A-Za-z0-9_-]{24,}\b)(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{24,}\b/g,
];
const DIGITS = /(?<![:\d])\d{6,}/g;
// A URL: scheme, then everything up to a space, a quote or a bracket. Its query and hash go.
const URL_RE = /\b(?:https?|wss?|chrome-extension|moz-extension|blob):\/\/[^\s"'`<>()]+/gi;
// A quoted run long enough to be words a person wrote, not a property name.
const QUOTED = /(["'`])(?:(?!\1)[^\\\n]|\\.){25,}\1/g;

/** A path segment that names a record or a code rather than a page. */
function idLike(segment: string): boolean {
  if (segment.length === 0) return false;
  if (/^\d+$/.test(segment)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(segment)) return true;
  // Long enough and mixed with digits: a code, a hash or a token. Chunk names keep their file extension.
  return segment.length >= 12 && /\d/.test(segment) && /[A-Za-z]/.test(segment) && !/\.(?:m?js|css|map|json|html)$/i.test(segment);
}

/** A path with every id-like segment as `:id`, at most MAX_PAGE characters. */
export function scrubPath(path: string): string {
  const bare = path.split(/[?#]/)[0] ?? "";
  const parts = bare.split("/").map((s) => (idLike(s) ? ":id" : s));
  return parts.join("/").slice(0, MAX_PAGE) || "/";
}

/** One URL without its query and hash, with ids in its path as `:id`. */
function scrubUrl(url: string): string {
  // A line and column at the end stay, even after a query (Vercel adds ?dpl= to its scripts): they are the frame.
  const pos = /(:\d+(?::\d+)?)$/.exec(url)?.[1] ?? "";
  const cut = (pos ? url.slice(0, -pos.length) : url).split(/[?#]/)[0] ?? "";
  const m = /^([a-z-]+:\/\/[^/]*)(\/.*)?$/i.exec(cut);
  if (!m) return cut;
  const path = (m[2] ?? "").replace(/:\d+(?::\d+)?$/, "");
  return `${m[1]}${path ? scrubPath(path) : ""}${pos}`;
}

/** The text with every rule above applied, before any cut. */
export function scrubText(text: string): string {
  let s = String(text);
  s = s.replace(URL_RE, scrubUrl);
  s = s.replace(EMAIL, "<email>");
  s = s.replace(UUID, "<id>");
  for (const k of KEYS) s = s.replace(k, "<key>");
  s = s.replace(QUOTED, (_m, q: string) => `${q}<text>${q}`);
  s = s.replace(DIGITS, "<n>");
  return s;
}

/** A message: scrubbed, on one line, at most MAX_MESSAGE characters. Empty becomes "Unknown error". */
export function scrubMessage(text: unknown): string {
  const s = scrubText(typeof text === "string" ? text : String(text ?? ""))
    .replace(/\s+/g, " ")
    .trim();
  return (s || "Unknown error").slice(0, MAX_MESSAGE);
}

/** A stack: scrubbed, its first MAX_FRAMES frames after the message line, at most MAX_STACK characters. Null when there is none. */
export function scrubStack(stack: unknown): string | null {
  if (typeof stack !== "string" || !stack.trim()) return null;
  const lines = stack
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim());
  // V8 starts with the message line; Firefox and Safari start with a frame.
  const frames = lines.filter((l) => isFrame(l)).slice(0, MAX_FRAMES);
  if (!frames.length) return null;
  const out = frames.map((l) => scrubText(l.trim())).join("\n");
  return out.slice(0, MAX_STACK);
}

/** Whether a stack line is a frame: V8's "at ...", or Firefox and Safari's "name@url". */
function isFrame(line: string): boolean {
  const t = line.trim();
  return /^at\s/.test(t) || /@.*:\d+(?::\d+)?$/.test(t) || /^[\w$.<>]*@/.test(t);
}

/**
 * The top frame as the fingerprint reads it: the function's name and the
 * script's file name, with no line, column or build hash, so one fault
 * groups across deploys. Empty when the stack has no frame.
 */
export function topFrame(stack: string | null): string {
  const first = stack?.split("\n").find((l) => isFrame(l));
  if (!first) return "";
  const t = first.trim();
  let fn = "";
  let where = t;
  const v8 = /^at\s+(?:(.+?)\s+\()?(.+?)\)?$/.exec(t);
  if (v8) {
    fn = v8[1] ?? "";
    where = v8[2] ?? "";
  } else {
    const at = t.lastIndexOf("@");
    fn = at > 0 ? t.slice(0, at) : "";
    where = at >= 0 ? t.slice(at + 1) : t;
  }
  const file = (where.replace(/:\d+(?::\d+)?$/, "").split("/").pop() ?? "")
    // A build hash in a chunk's name: 8 or more hex or base64 characters between separators.
    .replace(/[0-9a-f]{8,}|(?<=[._-])[A-Za-z0-9_-]{8,}(?=\.)/gi, "<h>");
  return `${fn.replace(/^async\s+/, "").slice(0, 80)}@${file.slice(0, 100)}`.slice(0, 200);
}

/**
 * The message as the fingerprint reads it: numbers, ids, quoted strings and
 * hex runs made the same, so "index 3" and "index 7" are one fault.
 */
export function normalizeMessage(message: string): string {
  return message
    .replace(/(["'`]).*?\1/g, "<s>")
    .replace(/<(?:n|id|key|email|text)>/g, "<v>")
    .replace(/\b0x[0-9a-f]+\b/gi, "<v>")
    .replace(/\d+(?:\.\d+)?/g, "<v>")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** A failed call to one of Coere's own routes, as httpLine writes it: method, route and status. */
const HTTP_LINE = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \/\S* \d{3}\b/;

/**
 * What the fingerprint is made from, before the server hashes it. The page
 * dedupes on it too. A failed call groups by its route and status as they
 * are, so a 503 and a 500 of one route are two faults.
 */
export function groupKey(kind: ErrorKind, message: string, stack: string | null): string {
  const http = HTTP_LINE.exec(message)?.[0];
  if (http) return `${kind}|${http}|${normalizeMessage(message.slice(http.length))}|${topFrame(stack)}`;
  return `${kind}|${normalizeMessage(message)}|${topFrame(stack)}`;
}

/** `POST /api/v1/cloud/app/call 503`, ids in the route as `:id` and no query, with the reason after it when there is one. */
export function httpLine(method: string, route: string, status: number, reason?: string | null): string {
  return `${method.toUpperCase()} ${scrubPath(route)} ${status}${reason ? `: ${reason}` : ""}`;
}

/** Whether a failed answer from this site is one the Dev page records: 5xx from /api/, never the report route itself. */
export function reportedFailure(path: string, status: number): boolean {
  return status >= 500 && status <= 599 && path.startsWith("/api/") && !path.startsWith("/api/dev-errors");
}
