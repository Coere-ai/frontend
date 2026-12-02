import { isRecord } from "@/lib/v1/body";

import { userIncomingPrefix } from "./index-types";

/**
 * The rules of the memory upload (docs/accounts.md 8.6): what the extension
 * may ask to upload, where a staged file goes, and which staged path a
 * commit may name. A staged path is checked against the caller's own
 * folder, so one account can never commit another's file.
 */

/**
 * No memory file is ever over 50 MiB, whatever the plan: Supabase Storage's
 * project wide upload limit, which a bucket's own limit cannot raise (and
 * which the Free plan cannot change). A larger cap would hand out upload
 * addresses Storage then refuses.
 */
export const MEMORY_FILE_CAP = 50 * 1024 * 1024;

export function fileLimit(planStorageBytes: number): number {
  return Math.min(Math.max(0, planStorageBytes), MEMORY_FILE_CAP);
}

export interface UploadRequest {
  bytes: number;
  digest: string;
}

export function parseUploadRequest(body: unknown): UploadRequest | null {
  if (!isRecord(body)) return null;
  const { bytes, digest } = body;
  if (typeof bytes !== "number" || !Number.isInteger(bytes) || bytes < 1) return null;
  if (typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest)) return null;
  return { bytes, digest };
}

/**
 * The account's one staged path: `<user id>/incoming/staged.coere`. Fixed,
 * not fresh per upload, because a signed upload address cannot be revoked
 * and lives 2 hours: with a new path each time, a client could ask for many
 * addresses before using any and fill Storage with a file at each. Every
 * address it holds now names the same object, which a later upload
 * replaces (the address is signed with upsert).
 */
export function stagedPath(userId: string): string {
  return `${userIncomingPrefix(userId)}staged.coere`;
}

/** The commit's `path` when it is the caller's own staged path, else null. */
export function parseCommitPath(body: unknown, userId: string): string | null {
  if (!isRecord(body) || typeof body.path !== "string") return null;
  return body.path === stagedPath(userId) ? body.path : null;
}
