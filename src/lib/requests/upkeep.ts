/**
 * Reads requests_upkeep's answer (migration 20261211000000_admin_round,
 * section R): the resume files no application points to any more, for the
 * proxy's hourly turn to remove through the Storage API. Only names the
 * server itself makes are passed on, at most 200, so an odd row can never
 * point the removal anywhere else. Pure, so the tests pin it.
 */

const RESUME_NAME = /^[0-9a-f]{32}\.(?:pdf|doc|docx)$/;

export function orphanResumes(data: unknown): string[] {
  const list = data && typeof data === "object" ? (data as { orphans?: unknown }).orphans : null;
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((n): n is string => typeof n === "string" && RESUME_NAME.test(n)))].slice(0, 200);
}
