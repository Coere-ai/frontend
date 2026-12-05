/**
 * The signed rules document (coere-v2 docs/design/v4-thin.md 6.1) as the
 * front door reads it: only its seq, its minimum version and its switches.
 * The site cannot check the signature (the public keys live in coere-v2's
 * `packages/platforms/src/rules/keys.ts`, and the extension checks it), so
 * it serves the text exactly as published and reads the switches from a
 * document whose shape is right. A document from apps/cloud could at worst
 * turn things off here; the extension still refuses one that is not signed.
 *
 * Pure: the tests and the cache share it.
 */

export const PLATFORM_IDS = ["chatgpt", "claude", "gemini", "deepseek", "kimi", "perplexity", "grok", "copilot", "meta_ai"] as const;
export type PlatformId = (typeof PLATFORM_IDS)[number];

export interface SiteFlags {
  capture: boolean;
  import: boolean;
}

export interface RulesFlags {
  capture: boolean;
  autoCapture: boolean;
  import: boolean;
  sites: Partial<Record<PlatformId, SiteFlags>>;
}

/** What the front door keeps of a document: the text to serve and what it reads from it. */
export interface RulesSnapshot {
  text: string;
  seq: number;
  minVersion: string;
  flags: RulesFlags;
}

/** The most a document may be. Today's nine sites come to a few tens of KiB. */
export const RULES_MAX_BYTES = 1024 * 1024;

/** Nothing turned off: what runs with no document (6.3). */
export const OPEN_FLAGS: RulesFlags = { capture: true, autoCapture: true, import: true, sites: {} };

const VERSION = /^\d{1,5}(\.\d{1,5}){0,3}$/;
const TOP_KEYS = new Set(["schema", "seq", "issued", "minVersion", "flags", "sites", "sig"]);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isPlatform = (id: string): id is PlatformId => (PLATFORM_IDS as readonly string[]).includes(id);

function readFlags(v: unknown): RulesFlags | null {
  if (!isObject(v) || !isObject(v.sites)) return null;
  if (typeof v.capture !== "boolean" || typeof v.autoCapture !== "boolean" || typeof v.import !== "boolean") return null;
  const sites: RulesFlags["sites"] = {};
  for (const [id, site] of Object.entries(v.sites)) {
    if (!isPlatform(id) || !isObject(site) || typeof site.capture !== "boolean" || typeof site.import !== "boolean") return null;
    sites[id] = { capture: site.capture, import: site.import };
  }
  return { capture: v.capture, autoCapture: v.autoCapture, import: v.import, sites };
}

/** The snapshot of a published document, or null when its text is not one. */
export function readRulesText(text: string): RulesSnapshot | null {
  if (new TextEncoder().encode(text).byteLength > RULES_MAX_BYTES) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(raw) || Object.keys(raw).some((k) => !TOP_KEYS.has(k))) return null;
  if (raw.schema !== 1 || typeof raw.seq !== "number" || !Number.isSafeInteger(raw.seq) || raw.seq < 0) return null;
  if (typeof raw.minVersion !== "string" || !VERSION.test(raw.minVersion) || !isObject(raw.sites)) return null;
  const sig = raw.sig;
  if (!isObject(sig) || sig.alg !== "ES256" || typeof sig.kid !== "string" || typeof sig.value !== "string") return null;
  const flags = readFlags(raw.flags);
  if (!flags) return null;
  return { text, seq: raw.seq, minVersion: raw.minVersion, flags };
}

/** Whether a site may capture and import under these flags. A site the flags leave out is on. */
export function siteOn(flags: RulesFlags, id: PlatformId): SiteFlags {
  const site = flags.sites[id] ?? { capture: true, import: true };
  return { capture: flags.capture && site.capture, import: flags.import && site.import };
}

/** True when `version` is lower than `minVersion`, part by part, a missing part reading as 0. False for a version that is not one. */
export function belowMinVersion(version: string, minVersion: string): boolean {
  if (!VERSION.test(version) || !VERSION.test(minVersion)) return false;
  const a = version.split(".").map(Number);
  const b = minVersion.split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x < y;
  }
  return false;
}

/** The `platform` field of a JSON body, when it names a known site. */
export function bodyPlatform(bytes: Uint8Array): PlatformId | null {
  if (bytes.byteLength === 0 || bytes.byteLength > 64 * 1024) return null;
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return isObject(v) && typeof v.platform === "string" && isPlatform(v.platform) ? v.platform : null;
  } catch {
    return null;
  }
}
