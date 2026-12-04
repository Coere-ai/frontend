// GET /rest/v1/ on the fake Supabase: the OpenAPI (Swagger 2.0) description
// PostgREST serves at its root, read from the catalog of the PGlite
// database. It keeps PostgREST's own shape where the site reads it: one
// definition per table or view the role may select, `required` for every
// NOT NULL column, `format` as the Postgres type, `default`, `enum`, and the
// notes PostgREST writes in a column's description ("This is a Primary
// Key.<pk/>" and "This is a Foreign Key to `t.c`.<fk table='t' column='c'/>").
// Paths carry post, patch and delete for a table and get alone for a view.

const TYPE = {
  smallint: "integer",
  integer: "integer",
  bigint: "integer",
  numeric: "number",
  real: "number",
  "double precision": "number",
  boolean: "boolean",
};

export async function openApi(db, role) {
  const { rows: rels } = await db.query(
    `select c.oid, c.relname as name, c.relkind as kind, obj_description(c.oid, 'pg_class') as comment
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
        and has_table_privilege($1, c.oid, 'select')
      order by c.relname`,
    [role],
  );
  const { rows: cols } = await db.query(
    `select a.attrelid as oid, a.attname as name, a.attnotnull as notnull,
            pg_get_expr(d.adbin, d.adrelid) as def,
            case when tn.nspname = 'pg_catalog' then format_type(a.atttypid, a.atttypmod)
                 else tn.nspname || '.' || t.typname end as format,
            t.typtype as typtype,
            (select array_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid = a.atttypid) as labels,
            col_description(a.attrelid, a.attnum) as comment
       from pg_attribute a
       join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
       join pg_type t on t.oid = a.atttypid join pg_namespace tn on tn.oid = t.typnamespace
       left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where n.nspname = 'public' and a.attnum > 0 and not a.attisdropped
      order by a.attrelid, a.attnum`,
  );
  const { rows: keys } = await db.query(
    `select c.conrelid as oid, c.contype as type, a.attname as col, fc.relname as ftable, fa.attname as fcol
       from pg_constraint c
       join pg_namespace n on n.oid = c.connamespace
       cross join lateral unnest(c.conkey) with ordinality k(attnum, i)
       join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
       left join pg_class fc on fc.oid = c.confrelid
       left join pg_namespace fn on fn.oid = fc.relnamespace
       left join pg_attribute fa on fa.attrelid = c.confrelid and fa.attnum = c.confkey[k.i]
      where n.nspname = 'public' and (c.contype = 'p' or (c.contype = 'f' and fn.nspname = 'public'))`,
  );
  const definitions = {};
  const paths = { "/": { get: { produces: ["application/openapi+json", "application/json"], responses: { 200: { description: "OK" } } } } };
  for (const rel of rels) {
    const properties = {};
    const required = [];
    for (const c of cols.filter((x) => x.oid === rel.oid)) {
      const notes = [];
      if (keys.some((k) => k.oid === rel.oid && k.type === "p" && k.col === c.name)) notes.push("This is a Primary Key.<pk/>");
      for (const k of keys.filter((k) => k.oid === rel.oid && k.type === "f" && k.col === c.name)) notes.push(`This is a Foreign Key to \`${k.ftable}.${k.fcol}\`.<fk table='${k.ftable}' column='${k.fcol}'/>`);
      const note = notes.length ? `Note:\n${notes.join("\n")}` : null;
      const description = [c.comment, note].filter(Boolean).join("\n\n") || undefined;
      const array = c.format.endsWith("[]");
      const prop = { ...(c.def !== null ? { default: c.def.replace(/^'(.*)'::[a-z ]+$/, "$1") } : {}), ...(description ? { description } : {}), format: c.format };
      if (c.labels) prop.enum = c.labels;
      if (array) Object.assign(prop, { type: "array", items: { type: TYPE[c.format.slice(0, -2)] ?? "string" } });
      else if (c.format === "json" || c.format === "jsonb") {
        /* PostgREST leaves JSON untyped. */
      } else prop.type = TYPE[c.format] ?? "string";
      properties[c.name] = prop;
      if (c.notnull) required.push(c.name);
    }
    definitions[rel.name] = { ...(rel.comment ? { description: rel.comment } : {}), ...(required.length ? { required } : {}), properties, type: "object" };
    const read = { get: { tags: [rel.name], responses: { 200: { description: "OK" } } } };
    paths[`/${rel.name}`] = rel.kind === "r" || rel.kind === "p" ? { ...read, post: { tags: [rel.name] }, delete: { tags: [rel.name] }, patch: { tags: [rel.name] } } : read;
  }
  return {
    swagger: "2.0",
    info: { description: "", title: "standard public schema", version: "12.2.3" },
    host: "localhost",
    basePath: "/",
    schemes: ["https"],
    consumes: ["application/json", "application/vnd.pgrst.object+json", "text/csv"],
    produces: ["application/json", "application/vnd.pgrst.object+json", "text/csv"],
    paths,
    definitions,
  };
}
