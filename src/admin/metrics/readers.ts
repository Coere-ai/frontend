"use client";

import { useEffect, useState } from "react";

import { getJson } from "../tools/server";

import { rememberedRange } from "./range-memory";
import { formatValue, readPath, type LiveValue, type ReaderId } from "./registry";

/**
 * Live figures for Spotlight's rows: each reader is the admin data route
 * its page reads, at the range that page shows now. A reader loads only
 * when a row that needs it is on screen, once for every row that shares
 * it, and its answer is kept for a minute.
 */

const TTL_MS = 60_000;

/** The route a reader answers from, at the page's remembered range. */
export function readerUrl(reader: ReaderId): string {
  const growthRange = (page: string) => rememberedRange(page) ?? "30d";
  switch (reader) {
    case "statistics":
      return "/api/admin/statistics";
    case "activity": {
      const r = rememberedRange("statistics") ?? "30d";
      return `/api/admin/activity?range=${encodeURIComponent(r)}&tz=UTC`;
    }
    case "growth":
      return `/api/admin/growth?range=${encodeURIComponent(growthRange("growth"))}`;
    case "retention":
      return `/api/admin/retention?range=${encodeURIComponent(growthRange("retention"))}`;
    case "cost":
      return `/api/admin/cost?range=${encodeURIComponent(rememberedRange("spending") ?? "month")}`;
    case "users":
      return "/api/admin/users";
    case "email":
      return `/api/admin/email?days=${encodeURIComponent(rememberedRange("email") ?? "30")}`;
    case "security":
      return `/api/admin/security?days=${encodeURIComponent(rememberedRange("security") ?? "30")}`;
    case "limits":
      return "/api/admin/limits";
    case "organizations":
      return "/api/admin/organizations";
    case "interested":
      return "/api/admin/interested?list=developers";
    case "builds":
      return `/api/admin/builds?days=${encodeURIComponent(rememberedRange("dev-builds") ?? "30")}`;
  }
}

const cache = new Map<string, { at: number; answer: Promise<unknown> }>();

export function loadReader(reader: ReaderId, now = Date.now()): Promise<unknown> {
  const url = readerUrl(reader);
  const hit = cache.get(url);
  if (hit && now - hit.at < TTL_MS) return hit.answer;
  const answer = getJson<unknown>(url).catch((err) => {
    cache.delete(url);
    throw err;
  });
  cache.set(url, { at: now, answer });
  return answer;
}

/** A row's live figure as the page writes it; null while it loads, when it fails, or with none. */
export function useLiveValue(value: LiveValue | undefined): string | null {
  const [shown, setShown] = useState<{ key: string; text: string | null } | null>(null);
  const key = value ? `${value.reader}:${value.path}` : "";
  useEffect(() => {
    if (!value) return;
    let live = true;
    loadReader(value.reader)
      .then((data) => live && setShown({ key, text: formatValue(readPath(data, value.path), value.format) }))
      .catch(() => live && setShown({ key, text: null }));
    return () => {
      live = false;
    };
  }, [key, value]);
  return shown && shown.key === key ? shown.text : null;
}
