import type { BridgeResult } from "@/lib/connect/bridge";
import { readRulesText, type RulesFlags } from "@/lib/v1/cloud/rules";

import { AI_NAMES } from "./activity";

/**
 * The Dev page's Rules section (coere-v2 docs/design/v4-thin.md 6): what
 * coere.ai serves at /api/v1/cloud/rules, and the answer of this browser's
 * Coere to the Publish rules button (`coere.rules.refresh`). CI signs and
 * publishes the rules when their source files change on main; the button
 * makes this browser's Coere fetch them now, and every other Coere fetches
 * them on its next call to coere.ai, whose answers name the newest seq.
 *
 * Pure: the section and the tests share it.
 */

export const RULES_PATH = "/api/v1/cloud/rules";
export const REFRESH_MESSAGE = { type: "coere.rules.refresh" } as const;

export type PublishedView =
  | { kind: "none" }
  | { kind: "error" }
  | { kind: "ok"; seq: number; issued: string | null; minVersion: string; off: string[] };

/** What a switch turns off, as lines: "Capture everywhere", "Grok: capture and import". */
export function offLines(flags: RulesFlags): string[] {
  const out: string[] = [];
  if (!flags.capture) out.push("Capture everywhere");
  if (!flags.autoCapture) out.push("Saving as you chat everywhere");
  if (!flags.import) out.push("Importing everywhere");
  for (const [id, site] of Object.entries(flags.sites)) {
    const parts = [site.capture ? null : "capture", site.import ? null : "import"].filter(Boolean);
    if (parts.length > 0) out.push(`${AI_NAMES[id] ?? id}: ${parts.join(" and ")}`);
  }
  return out;
}

/** The served document as the section shows it. 404 is no document; anything unreadable is an error. */
export function readPublishedRules(status: number, text: string): PublishedView {
  if (status === 404) return { kind: "none" };
  if (status !== 200) return { kind: "error" };
  const snapshot = readRulesText(text);
  if (!snapshot) return { kind: "error" };
  const issued = (JSON.parse(text) as { issued?: unknown }).issued;
  return { kind: "ok", seq: snapshot.seq, issued: typeof issued === "string" ? issued : null, minVersion: snapshot.minVersion, off: offLines(snapshot.flags) };
}

/** The section's lines for the served document. */
export function publishedLines(view: PublishedView): string[] {
  if (view.kind === "none") return ["Nothing is published yet. Every Coere runs on the rules it was built with."];
  if (view.kind === "error") return ["The published rules could not be read."];
  const lines = [`Published: seq ${view.seq}${view.issued ? `, signed ${view.issued.slice(0, 16).replace("T", " ")} UTC` : ""}.`];
  lines.push(view.minVersion === "0.0.0" ? "No minimum version." : `Minimum version: ${view.minVersion}.`);
  lines.push(view.off.length === 0 ? "Every switch is on." : `Switched off: ${view.off.join(", ")}.`);
  return lines;
}

/** The line after Publish rules, from the first Coere in this browser that answered. */
export function refreshLine(results: BridgeResult[]): string {
  const answered = results.find((r) => r.ok);
  if (!answered || !answered.ok) return "No Coere in this browser answered. Every Coere takes the rules on its next call to coere.ai.";
  const a = answered.answer as { ok?: unknown; seq?: unknown } | null;
  if (a?.ok === true && typeof a.seq === "number") return `This browser's Coere now runs on seq ${a.seq}. Every other Coere takes it on its next call to coere.ai.`;
  return "This browser's Coere could not take the rules, so it keeps the ones it had. Before the key ceremony it refuses every document.";
}
