/**
 * The one formula for tokens saved and time saved, and the timing
 * histogram's quantile (docs/accounts.md 15 and 17). The database has the
 * same three (growth_original_tokens, growth_time_saved_seconds,
 * growth_hist_quantile), and a test runs both on the same numbers.
 *
 * - Tokens saved for a context import: the tokens of the chats behind the
 *   memories, less what Coere sent, floored at 0. The extension works it out
 *   per import.
 * - Original context tokens, per UTC day and AI: the source tokens the
 *   extension measured, when its measures cover every import counted that
 *   day for that AI; else tokens saved plus tokens sent, the larger of the
 *   source and the block per import, which every version sends.
 * - Time saved: the original context read again by hand, at 0.75 words a
 *   token and 238 words a minute (the mean silent reading rate for English
 *   non fiction, Brysbaert 2019), so tokens x 45 / 238 seconds.
 */

export const WORDS_PER_TOKEN = 0.75;
export const READ_WORDS_PER_MINUTE = 238;

/** The sentence the admin pages print under the two figures. */
export const SAVINGS_FORMULA =
  "Tokens saved: the chats behind each import, less what Coere sent. Time saved: the tokens of those chats at 0.75 words a token, read at 238 words a minute.";

export function tokensSaved(sourceTokens: number, injectedTokens: number): number {
  return Math.max(0, sourceTokens - injectedTokens);
}

/** One UTC day and AI of context imports: the activity counts, and the extension's measures when it sent any. */
export function originalTokens(counts: { uses: number; saved: number; sent: number }, measured: { runs: number; sourceTokens: number } | null): number {
  const pos = (n: number) => Math.max(0, n || 0);
  if (measured && pos(measured.runs) > 0 && pos(measured.runs) >= pos(counts.uses)) return pos(measured.sourceTokens);
  return pos(counts.saved) + pos(counts.sent);
}

/** Whole seconds, rounded half away from zero as Postgres rounds. */
export function timeSavedSeconds(originalTokens: number): number {
  const t = Math.max(0, originalTokens || 0);
  return Math.round((t * 45) / 238);
}

/** The bucket edges of every timing histogram, in ms. Bucket i is [edge i, edge i + 1); the last is [120000, infinity). */
export const TIMING_EDGES_MS = [0, 100, 250, 500, 1000, 2000, 4000, 8000, 15000, 30000, 60000, 120000] as const;

/** The bucket a duration falls in. */
export function bucketOf(ms: number): number {
  let i = 0;
  for (let k = 0; k < TIMING_EDGES_MS.length; k++) if (ms >= TIMING_EDGES_MS[k]) i = k;
  return i;
}

/**
 * A quantile of a histogram, in ms: the bucket where the running count
 * reaches q of the total, interpolated linearly inside it; the last bucket
 * answers 120000. Null for an empty or malformed histogram.
 */
export function quantileMs(hist: readonly number[], q: number): number | null {
  if (hist.length !== 12) return null;
  const counts = hist.map((n) => Math.max(0, Number(n) || 0));
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  const target = Math.min(Math.max(q, 0), 1) * total;
  let before = 0;
  for (let i = 0; i < 12; i++) {
    const n = counts[i];
    if (n > 0 && before + n >= target) {
      if (i === 11) return 120000;
      return TIMING_EDGES_MS[i] + ((target - before) / n) * (TIMING_EDGES_MS[i + 1] - TIMING_EDGES_MS[i]);
    }
    before += n;
  }
  return 120000;
}
