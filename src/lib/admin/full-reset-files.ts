/**
 * The Storage half of Reset everything (docs/admin.md 5.3): after
 * reset_account_everything deleted the rows, the account's files go. The
 * memory copy, its index and anything staged go as Reset memory removes
 * them, with the organization part; then thin v4's live memory files
 * (`memory/<user id>/live/`) and the account's whole folder in the `chats`
 * bucket (chat bodies, raw bodies and a staged upload). Before migration
 * 17 there is no `chats` bucket and no live folder: a list answers nothing
 * and nothing is removed.
 *
 * `clearFolder` takes its Storage calls handed in, so the tests drive it.
 */

/** One entry a Storage list answers: a file has an id, a folder does not. */
export interface StorageEntry {
  name: string;
  id: string | null;
}

/** The two Storage calls one bucket offers, narrowed for the tests. */
export interface FolderStore {
  /** The entries directly in a folder, at most 1,000; empty on any failure. */
  list(folder: string): Promise<StorageEntry[]>;
  remove(paths: string[]): Promise<void>;
}

/** Rounds of list and remove for one folder, at 1,000 names a list, before giving up on an absurd folder. */
const ROUNDS = 20;
/** How deep a folder may go: chat bodies sit at most two folders below the account's. */
const DEPTH = 4;

/**
 * Removes every file in `folder` and the folders below it. A list answers
 * at most 1,000 names, so it lists and removes until a round finds no file
 * left. Folders are emptied first; Storage has no folder of its own to
 * remove. Answers how many files it removed.
 */
export async function clearFolder(store: FolderStore, folder: string, depth = 0): Promise<number> {
  let removed = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const entries = await store.list(folder);
    if (entries.length === 0) return removed;
    const files = entries.filter((e) => e.id !== null).map((e) => `${folder}/${e.name}`);
    const subs = depth < DEPTH ? entries.filter((e) => e.id === null) : [];
    // Only folders too deep to follow are left: nothing more this can remove.
    if (files.length === 0 && subs.length === 0) return removed;
    for (const sub of subs) removed += await clearFolder(store, `${folder}/${sub.name}`, depth + 1);
    if (files.length > 0) await store.remove(files);
    removed += files.length;
  }
  return removed;
}

/** What the server action hands in: the memory copy's removal as Reset memory does it, and a store per bucket. */
export interface FullResetFiles {
  removeMemoryFiles(userId: string, orgId: string | null): Promise<void>;
  bucket(name: "memory" | "chats"): FolderStore;
}

/**
 * Reset memory's files, after its rows (docs/admin.md 5.2): the memory copy
 * and organization part, then thin v4's live memory files. Saved chats stay.
 */
export async function removeMemoryAndLiveFiles(files: FullResetFiles, userId: string, orgId: string | null): Promise<void> {
  await files.removeMemoryFiles(userId, orgId);
  await clearFolder(files.bucket("memory"), `${userId}/live`);
}

/** Every file of the account, after its rows: the memory copy and organization part, the live memory files, then the chats folder. */
export async function removeAccountFiles(files: FullResetFiles, userId: string, orgId: string | null): Promise<void> {
  await removeMemoryAndLiveFiles(files, userId, orgId);
  await clearFolder(files.bucket("chats"), userId);
}
