import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { kindOf, parseOpenApi, shortType } from "./openapi";
import { browserColumns, isEmail, isHidden, maskEmail, rightsOf } from "./policy";
import { coerce } from "./values";

// The schema from a recorded PostgREST description (the fake Supabase's
// GET /rest/v1/ over the real migrations, with a view and an enum added in
// PostgREST's own shape), then the browser's masking and rights rules.

export const DOC = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "openapi.json"), "utf8"));
const schema = parseOpenApi(DOC);
const table = (name: string) => schema.tables.find((t) => t.name === name)!;

test("every definition becomes a table, sorted, with its columns in order", () => {
  assert.deepEqual(schema.tables.map((t) => t.name).slice(0, 4), ["auth_codes", "device_codes", "devices", "email_suppressions"]);
  assert.equal(schema.tables.length, 14);
  const p = table("profiles");
  assert.equal(p.columns[0]!.name, "id");
  assert.deepEqual(p.pk, ["id"]);
  assert.equal(p.columns.find((c) => c.name === "display_name")!.comment, "What the person asked to be called.");
});

test("primary keys, composite keys and foreign keys come from PostgREST's notes", () => {
  assert.deepEqual(table("usage_daily").pk, ["user_id", "day"]);
  assert.deepEqual(table("usage_daily").columns.find((c) => c.name === "user_id")!.fk, { table: "profiles", column: "id" });
  const grants = schema.relations.filter((r) => r.from === "growth_plan_grants" && r.to === "plans").map((r) => r.fromColumn).sort();
  assert.deepEqual(grants, ["plan_id", "previous_plan_id"]);
  // A key to a table PostgREST does not expose (auth.users) has no note, so no line.
  assert.equal(schema.relations.some((r) => r.from === "auth_codes"), false);
  assert.ok(schema.relations.every((r) => schema.tables.some((t) => t.name === r.to)));
});

test("types, nullability, defaults and enums", () => {
  const p = table("profiles");
  const col = (n: string) => p.columns.find((c) => c.name === n)!;
  assert.deepEqual([col("created_at").short, col("created_at").kind, col("created_at").notNull, col("created_at").defaultValue], ["timestamptz", "timestamp", true, "now()"]);
  assert.deepEqual([col("email").notNull, col("email").kind], [false, "text"]);
  assert.deepEqual([col("status").kind, col("status").enumValues, col("status").short], ["enum", ["active", "suspended"], "account_status"]);
  assert.equal(col("monthly_limit_micros").short, "int8");
  assert.equal(table("user_settings").columns.find((c) => c.name === "settings")!.kind, "json");
  assert.equal(shortType("text[]"), "text[]");
  assert.equal(shortType("bigint[]"), "int8[]");
  assert.equal(kindOf("inet", null), "network");
  assert.equal(kindOf("character varying(40)", null), "text");
});

test("a view has no write paths, so it is not a table", () => {
  assert.equal(table("plan_names").isTable, false);
  assert.equal(table("plan_names").comment, "Plan names for the pricing page.");
  assert.equal(table("profiles").isTable, true);
  assert.equal(rightsOf(table("plan_names")).update, false);
});

test("a document without definitions is refused", () => {
  assert.throws(() => parseOpenApi({ swagger: "2.0" }));
  assert.throws(() => parseOpenApi(null));
});

test("secret looking columns are hidden, counts and times are not", () => {
  const h = (t: string, n: string) => isHidden(t, table(t).columns.find((c) => c.name === n)!);
  assert.equal(h("devices", "token_hash"), true);
  assert.equal(h("devices", "token_hint"), true);
  assert.equal(h("growth_invites", "code"), true);
  assert.equal(h("auth_codes", "email_key"), true);
  assert.equal(h("auth_codes", "code_hash"), true);
  assert.equal(h("rate_limits", "key"), true);
  assert.equal(h("security_events", "ip_hash"), true);
  assert.equal(h("devices", "id"), false);
  assert.equal(h("profiles", "email"), false);
  // A plain setting name, listed by table.
  assert.equal(h("site_settings", "key"), false);
  for (const [name, kind] of [["password", "text"], ["salt", "text"], ["sealed", "bytes"], ["signature", "text"], ["api_secret", "text"]] as const) {
    assert.equal(isHidden("any", { name, kind, fk: null }), true, name);
  }
  assert.equal(isHidden("any", { name: "tokens_saved", kind: "integer", fk: null }), false);
  assert.equal(isHidden("any", { name: "code_sent_at", kind: "timestamp", fk: null }), false);
  // `key` spares foreign keys and plain ids; other words do not.
  assert.equal(isHidden("any", { name: "api_key_id", kind: "uuid", fk: null }), false);
  assert.equal(isHidden("any", { name: "signing_key", kind: "uuid", fk: { table: "keys", column: "id" } }), false);
  assert.equal(isHidden("any", { name: "token_id", kind: "uuid", fk: null }), true);
});

test("emails are masked like the rest of the admin", () => {
  assert.equal(isEmail({ name: "email", kind: "text" }), true);
  assert.equal(isEmail({ name: "to_address", kind: "text" }), true);
  assert.equal(isEmail({ name: "email_sent", kind: "boolean" }), false);
  assert.equal(maskEmail("maya@fernhill.example"), "ma••@fernhill.example");
  assert.equal(maskEmail("jo@fernhill.example"), "j••@fernhill.example");
  assert.equal(maskEmail("nobody"), "••••");
  const cols = browserColumns(table("profiles"));
  assert.deepEqual(cols.filter((c) => c.email).map((c) => c.name), ["email"]);
});

test("rights: a hidden or email key is read only, the log is read only, accounts go through their page", () => {
  const hiddenKey = "Its key is hidden, so rows are read only.";
  assert.deepEqual(rightsOf(table("rate_limits")), { read: true, update: false, insert: false, delete: false, why: { update: hiddenKey, insert: hiddenKey, delete: hiddenKey } });
  assert.equal(rightsOf(table("device_codes")).update, false);
  assert.equal(rightsOf(table("email_suppressions")).update, false);
  assert.equal(rightsOf(table("security_events")).update, false);
  const p = rightsOf(table("profiles"));
  assert.deepEqual([p.update, p.insert, p.delete], [true, false, false]);
  // devices needs token_hash, which is hidden, so a new row cannot be made here.
  const d = rightsOf(table("devices"));
  assert.deepEqual([d.update, d.insert, d.delete], [true, false, true]);
  const s = rightsOf(table("site_settings"));
  assert.deepEqual([s.update, s.insert, s.delete], [true, true, true]);
});

test("values are checked against their type", () => {
  const c = (kind: string, extra: object = {}) => ({ name: "x", kind, notNull: false, enumValues: null, type: "text", ...extra }) as Parameters<typeof coerce>[0];
  assert.deepEqual(coerce(c("integer", { type: "bigint" }), "9007199254740993"), { ok: true, value: "9007199254740993" });
  assert.equal(coerce(c("integer", { type: "smallint" }), "40000").ok, false);
  assert.equal(coerce(c("integer"), "1.5").ok, false);
  assert.deepEqual(coerce(c("boolean"), true), { ok: true, value: true });
  assert.equal(coerce(c("uuid"), "nope").ok, false);
  assert.deepEqual(coerce(c("timestamp"), "2026-12-04T14:03:00Z"), { ok: true, value: "2026-12-04T14:03:00.000Z" });
  assert.equal(coerce(c("json"), "{bad").ok, false);
  assert.deepEqual(coerce(c("json"), '{"a":1}'), { ok: true, value: { a: 1 } });
  assert.equal(coerce(c("array"), '{"a":1}').ok, false);
  assert.equal(coerce(c("enum", { enumValues: ["a"] }), "b").ok, false);
  assert.deepEqual(coerce(c("text"), null), { ok: true, value: null });
  assert.equal(coerce(c("text", { notNull: true }), null).ok, false);
  assert.equal(coerce(c("bytes"), "x").ok, false);
});
