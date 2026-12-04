/**
 * The stable DOM id of a tile or a section on an admin page, so Spotlight
 * and the assistant can scroll to it and light it up. The shared building
 * blocks (Kpi, KpiButton, Section, Card) set it from their own label, so a
 * page gets its anchors without naming them one by one.
 *
 * Only the words before the first comma or bracket count, since that is
 * where a title starts to name the range or a count ("Cost per model, this
 * month", "Blocked addresses (3 live)"). A title that changes in its first
 * words passes its own id. Pure, so the registry test pins every anchor.
 */

export type AnchorKind = "tile" | "section";

export function slug(text: string): string {
  const head = text.split(/[,(]/)[0] ?? "";
  return head
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function anchorId(kind: AnchorKind, label: string): string {
  return `${kind}-${slug(label)}`;
}
