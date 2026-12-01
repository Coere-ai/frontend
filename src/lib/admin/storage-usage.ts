import "server-only";

import { supabase } from "@/lib/supabase";

import { isMissing } from "./activity";
import { num } from "./totals";
import type { BucketStat } from "./types";

/**
 * admin_storage_usage() read once: the rows with no folder are each bucket's
 * total, the rest are the first folders in the memory bucket (a user id, or
 * "org" for every organization's graphs together). It groups every object
 * in the memory bucket by folder, so only a read someone asked for uses it,
 * never a page's minute poll.
 */

export interface StorageRow {
  bucket: string;
  folder: string | null;
  objects: number;
  bytes: number;
}

export async function readStorageUsage(): Promise<StorageRow[]> {
  const { data, error } = await supabase().rpc("admin_storage_usage");
  if (error) throw new Error(`admin_storage_usage failed: ${error.code}`);
  return ((data ?? []) as Array<{ bucket_id: string; folder: string | null; objects: unknown; bytes: unknown }>).map((r) => ({
    bucket: r.bucket_id,
    folder: r.folder,
    objects: num(r.objects),
    bytes: num(r.bytes),
  }));
}

/**
 * Each bucket's objects and bytes from admin_storage_totals(), one row a
 * bucket, for the pages that poll. Before migration
 * 20261126300000_admin_people only admin_storage_usage() is there.
 */
export async function readStorageTotals(): Promise<BucketStat[]> {
  const { data, error } = await supabase().rpc("admin_storage_totals");
  if (isMissing(error)) return (await readStorageUsage()).filter((r) => r.folder === null).map(({ bucket, objects, bytes }) => ({ bucket, objects, bytes }));
  if (error) throw new Error(`admin_storage_totals failed: ${error.code}`);
  return ((data ?? []) as Array<{ bucket_id: string; objects: unknown; bytes: unknown }>).map((r) => ({
    bucket: r.bucket_id,
    objects: num(r.objects),
    bytes: num(r.bytes),
  }));
}

/** The memory bucket's total bytes. */
export const memoryBytes = (rows: readonly StorageRow[]): number =>
  rows.find((r) => r.bucket === "memory" && r.folder === null)?.bytes ?? 0;
