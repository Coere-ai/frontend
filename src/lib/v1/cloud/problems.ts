import { API_HEADERS, ERRORS_DOC, PROBLEMS, type ProblemCode } from "../http";
import { RULES_SEQ_HEADER } from "./routes";

/**
 * The cloud routes' error body (coere-v2 `@coere/api/cloud` problems.ts): the
 * site's problem details, plus the four codes of the cloud's own. The front
 * door answers only the site's codes and `disabled` and `update_required`;
 * `deleted` and `conflict` come from apps/cloud and pass through as sent.
 */

const CLOUD_ONLY = {
  deleted: { status: 409, title: "Chat deleted" },
  conflict: { status: 409, title: "Changed meanwhile" },
  update_required: { status: 426, title: "Update required" },
  disabled: { status: 403, title: "Turned off" },
} as const;

export type CloudProblemCode = ProblemCode | keyof typeof CLOUD_ONLY;

const ALL: Readonly<Record<CloudProblemCode, { status: number; title: string }>> = { ...PROBLEMS, ...CLOUD_ONLY };

export function cloudProblemBody(code: CloudProblemCode) {
  const p = ALL[code];
  return { type: `${ERRORS_DOC}#${code}`, title: p.title, status: p.status, code };
}

/** A problem answer with the rules seq the front door holds. `retryAfter` is in whole seconds. */
export function cloudProblem(code: CloudProblemCode, o: { seq?: number | null; retryAfter?: number } = {}): Response {
  const headers = new Headers({ ...API_HEADERS, "content-type": "application/problem+json" });
  if (o.seq !== undefined && o.seq !== null) headers.set(RULES_SEQ_HEADER, String(o.seq));
  if (o.retryAfter !== undefined) headers.set("retry-after", String(Math.max(1, Math.ceil(o.retryAfter))));
  return new Response(JSON.stringify(cloudProblemBody(code)), { status: ALL[code].status, headers });
}
