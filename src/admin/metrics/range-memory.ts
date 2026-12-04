"use client";

import { useState } from "react";

/**
 * The range each admin page shows, remembered for the page session, so a
 * jump from Spotlight or the assistant lands on the range the admin picked
 * last, and a live figure in search reads that same range. In memory only:
 * it lasts while the panel stays open and goes on reload.
 */

const picked = new Map<string, string>();

export function rememberedRange(page: string): string | undefined {
  return picked.get(page);
}

/** useState for a page's range, starting from the one picked last on that page. */
export function useRememberedRange<T extends string>(page: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => (picked.get(page) as T | undefined) ?? initial);
  const set = (v: T) => {
    picked.set(page, v);
    setValue(v);
  };
  return [value, set];
}
