import type { BrowserColumn, DbColumn, DbTable, TableRights } from "./types";

/**
 * What the table browser may show and change. Pure and client safe, so the
 * page and the server read the same rules; the server applies them again
 * on every read and write and never trusts the page's copy.
 *
 * Hidden columns: their values are never selected, so they never leave the
 * database, let alone reach the browser. A column is hidden when its name
 * holds one of the words below and it holds text, bytes, JSON or a uuid
 * (a count named `tokens_saved` or a time named `code_sent_at` is not a
 * secret). `key` is the one exception for foreign keys and plain ids:
 * `device_id` points at a row and is not a key in the secret sense.
 *
 * Emails are masked like the rest of the admin (`ma••@fernhill.example`)
 * and can be revealed one cell at a time. Hidden columns and emails are
 * never edited here.
 */

const SECRET_WORDS = ["hash", "secret", "token", "key", "code", "password", "salt", "seal", "signature"] as const;

/** Types that can carry a secret. Numbers, booleans and times cannot. */
const SECRET_KINDS = new Set(["text", "bytes", "json", "uuid", "array", "other", "network"]);

/**
 * Columns whose name trips a word above but which hold a plain name, never
 * a secret. Each is listed by table, so the same name elsewhere still hides.
 */
const NAMES_NOT_SECRET = new Set(["site_settings.key"]);

/** True when a column's values must never leave the server. */
export function isHidden(table: string, c: Pick<DbColumn, "name" | "kind" | "fk">): boolean {
  if (NAMES_NOT_SECRET.has(`${table}.${c.name}`)) return false;
  if (!SECRET_KINDS.has(c.kind)) return false;
  const name = c.name.toLowerCase();
  return SECRET_WORDS.some((w) => {
    if (!name.includes(w)) return false;
    // `key` spares a foreign key and a plain id such as `key_id`; every other word hides those too.
    if (w === "key" && (c.fk !== null || name === "id" || name.endsWith("_id"))) return false;
    return true;
  });
}

/** True for a column that holds an email address: its name says email or address, and it is text. */
export function isEmail(c: Pick<DbColumn, "name" | "kind">): boolean {
  if (c.kind !== "text") return false;
  const name = c.name.toLowerCase();
  return name.includes("email") || name === "to_address";
}

/** "maya@fernhill.example" as "ma••@fernhill.example", as the Email page masks it. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "••••";
  const user = email.slice(0, at);
  const keep = user.length <= 2 ? 1 : 2;
  return `${user.slice(0, keep)}${"•".repeat(Math.max(2, Math.min(6, user.length - keep)))}${email.slice(at)}`;
}

export function browserColumns(t: DbTable): BrowserColumn[] {
  return t.columns.map((c) => {
    const hidden = isHidden(t.name, c);
    return { ...c, hidden, email: !hidden && isEmail(c) };
  });
}

/** Tables only a dedicated page or the database itself writes. Shown here, never written. */
const READ_ONLY: Record<string, string> = {
  security_events: "The security log is written by the site alone.",
  security_event_kinds: "The security log's kinds change with a migration.",
  security_secret: "The security secret is never changed here.",
};

/** Tables whose rows go only through a page of their own. */
const NO_DELETE: Record<string, { note: string; href: string }> = {
  profiles: { note: "Delete an account from its page.", href: "/admin/users" },
};
const NO_INSERT: Record<string, string> = {
  profiles: "Accounts are made by signing up.",
};

/** Where a row of `table` is deleted instead, when raw deletes are refused. */
export function deleteElsewhere(table: string): { note: string; href: string } | null {
  return NO_DELETE[table] ?? null;
}

/**
 * What the browser may do with a table. Reading needs nothing more than
 * being exposed. Writing needs a real table (not a view) with a primary key
 * whose columns are all shown, so every write names one row. Inserting also
 * needs every required column (not null, no default) to be editable here.
 */
export function rightsOf(t: DbTable): TableRights {
  const cols = browserColumns(t);
  const off = (note: string): TableRights => ({ read: true, update: false, insert: false, delete: false, why: { update: note, insert: note, delete: note } });
  if (!t.isTable) return off("A view is shown and never written.");
  if (READ_ONLY[t.name]) return off(READ_ONLY[t.name]!);
  if (t.pk.length === 0) return off("No primary key, so rows are read only.");
  const keyCols = cols.filter((c) => t.pk.includes(c.name));
  if (keyCols.some((c) => c.hidden || c.email)) return off("Its key is hidden, so rows are read only.");
  const blockedRequired = cols.find((c) => c.notNull && c.defaultValue === null && (c.hidden || c.email));
  const editable = cols.some((c) => !c.pk && !c.hidden && !c.email);
  const insertNote = NO_INSERT[t.name] ?? (blockedRequired ? `New rows need ${blockedRequired.name}, which is not set here.` : null);
  const deleteNote = NO_DELETE[t.name]?.note ?? null;
  return {
    read: true,
    update: editable,
    insert: insertNote === null,
    delete: deleteNote === null,
    why: { update: editable ? null : "Nothing here can be changed.", insert: insertNote, delete: deleteNote },
  };
}
