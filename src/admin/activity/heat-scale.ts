/**
 * The heat ramp of the year graph and the peak times grid: discrete steps
 * of one hue, never a gradient. Level 0 is nothing at all and has its own
 * neutral cell; levels 1 to 4 split the cells that have something into four
 * groups of about the same size by value, so one huge day does not wash
 * every other day into the lightest step. Pure.
 *
 * The colours are tokens in stats.css (--color-heat-0 to --color-heat-4),
 * one set for light and one for dark, each checked with the dataviz
 * validator as an ordinal ramp against its own surface.
 */

export const HEAT_LEVELS = 4;

export type HeatLevel = 0 | 1 | 2 | 3 | 4;

/** The upper bound of each level 1 to 3; a value above the last is level 4. */
export function heatThresholds(values: readonly number[]): number[] {
  const some = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (!some.length) return [];
  const at = (q: number) => some[Math.min(some.length - 1, Math.floor(q * (some.length - 1)))]!;
  // Equal cuts are kept: the level between them is simply never drawn.
  return [at(0.25), at(0.5), at(0.75)];
}

export function heatLevel(value: number, thresholds: readonly number[]): HeatLevel {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (!thresholds.length) return 4;
  for (let i = 0; i < thresholds.length; i++) if (value <= thresholds[i]!) return (i + 1) as HeatLevel;
  return HEAT_LEVELS as HeatLevel;
}

export const heatColor = (level: HeatLevel): string => `var(--color-heat-${level})`;

export interface HeatStep {
  level: HeatLevel;
  words: string;
}

/**
 * The legend: none, then each level's range. A level whose cut equals the
 * one below it is never drawn (heatLevel stops at the lower one), so it is
 * left out, and each bound is named once.
 */
export function heatLegend(thresholds: readonly number[], format: (n: number) => string): HeatStep[] {
  const steps: HeatStep[] = [{ level: 0, words: "None" }];
  if (!thresholds.length) return steps;
  thresholds.forEach((v, i) => {
    if (i === 0 || v > thresholds[i - 1]!) steps.push({ level: (i + 1) as HeatLevel, words: `Up to ${format(v)}` });
  });
  steps.push({ level: HEAT_LEVELS as HeatLevel, words: `More than ${format(thresholds.at(-1)!)}` });
  return steps;
}
