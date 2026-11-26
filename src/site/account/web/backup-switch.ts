/**
 * The words of a memory backup switch on /account (backup.tsx). Pure, so
 * the tests pin them.
 */

export type BackupField = "sync" | "includeSensitive";

/** What the button asks first, or null when the change removes nothing: only turning the backup off deletes the copy. */
export function switchQuestion(field: BackupField, on: boolean): string | null {
  return field === "sync" && on ? "Delete the copy of your memory on coere.ai? Coere stops backing it up until you turn the backup on here again." : null;
}

/** The button's label, and what it reads while the change is saved. */
export function switchLabel(on: boolean, pending: boolean): string {
  if (pending) return on ? "Turning off" : "Turning on";
  return on ? "Turn off" : "Turn on";
}
