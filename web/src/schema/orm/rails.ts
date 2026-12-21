import type { Dialect } from "../dialects";
import type { Column, Constraint, Statement, Table } from "../model";
import { type Line, linesOf, nameKey, nameRef, spanIn, trimmed } from "./lines";

// M36.2: a ```ruby block of Rails `create_table` calls, as schema.rb writes them, read into the
// schema model (D49). Each table gets the bigint `id` Rails makes unless the call says `id: false`.

/** Each Rails column type's SQL type in a dialect, before `limit`, `precision` and `scale`. */
const types: Readonly<Record<string, Readonly<Record<"postgresql" | "mysql" | "sqlite", string>>>> = {
  string: { postgresql: "character varying", mysql: "varchar", sqlite: "varchar" },
  text: { postgresql: "text", mysql: "text", sqlite: "text" },
  integer: { postgresql: "integer", mysql: "int", sqlite: "integer" },
  bigint: { postgresql: "bigint", mysql: "bigint", sqlite: "integer" },
  float: { postgresql: "double precision", mysql: "float", sqlite: "real" },
  decimal: { postgresql: "numeric", mysql: "decimal", sqlite: "decimal" },
  boolean: { postgresql: "boolean", mysql: "boolean", sqlite: "boolean" },
  date: { postgresql: "date", mysql: "date", sqlite: "date" },
  datetime: { postgresql: "timestamp", mysql: "datetime", sqlite: "datetime" },
  timestamp: { postgresql: "timestamp", mysql: "timestamp", sqlite: "datetime" },
  time: { postgresql: "time", mysql: "time", sqlite: "time" },
  binary: { postgresql: "bytea", mysql: "blob", sqlite: "blob" },
  json: { postgresql: "json", mysql: "json", sqlite: "json" },
  jsonb: { postgresql: "jsonb", mysql: "json", sqlite: "json" },
  uuid: { postgresql: "uuid", mysql: "char", sqlite: "varchar" },
};

const createTable = /^\s*create_table\s+"([^"]+)"(.*?)\s+do\s+\|\w+\|\s*$/;
const columnLine = /^\s*\w+\.(\w+)\s+"([^"]+)"(.*)$/;
const indexLine = /^\s*\w+\.index\s+\[([^\]]*)\](.*)$/;
const foreignKey = /^\s*add_foreign_key\s+"([^"]+)",\s*"([^"]+)"(.*)$/;
const addIndex = /^\s*add_index\s+"([^"]+)",\s*\[([^\]]*)\](.*)$/;

const option = (text: string, name: string): string | undefined => new RegExp(`\\b${name}:\\s*("[^"]*"|-> \\{[^}]*\\}|[^,\\s]+)`).exec(text)?.[1];
const names = (text: string): string[] => [...text.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? "");

/** A default as SQL writes it: a string in single quotes, a lambda's SQL as written. */
function defaultOf(value: string): string {
  if (value.startsWith('"')) return `'${value.slice(1, -1).replaceAll("'", "''")}'`;
  const lambda = /^-> \{\s*"([^"]*)"\s*\}$/.exec(value);
  return lambda?.[1] ?? value;
}

/** The singular Rails names a table's foreign key column after, such as user_id for users. */
function singular(table: string): string {
  if (table.endsWith("ies")) return `${table.slice(0, -3)}y`;
  if (/(ss|x|ch|sh)es$/.test(table)) return table.slice(0, -2);
  return table.endsWith("s") ? table.slice(0, -1) : table;
}

/** The statements a ```ruby block of create_table calls holds, between `from` and `to` in the note. */
export function railsStatements(note: string, from: number, to: number, dialect: Dialect): Statement[] {
  const flavor = dialect.id === "mysql" ? "mysql" : dialect.id === "sqlite" ? "sqlite" : "postgresql";
  const lines = linesOf(note, from, to);
  const statements: Statement[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at] as Line;
    const opens = createTable.exec(line.text);
    const key = foreignKey.exec(line.text);
    const added = addIndex.exec(line.text);
    if (key) {
      const [, table = "", target = "", rest = ""] = key;
      const column = option(rest, "column");
      const span = trimmed(line);
      const fk: Constraint = { kind: "foreignKey", columns: [nameRef(column ? column.replaceAll('"', "") : `${singular(target)}_id`, span)], table: nameRef(target, spanIn(line, `"${target}"`)), refColumns: [nameRef(option(rest, "primary_key")?.replaceAll('"', "") ?? "id", span)], ...(option(rest, "on_delete") ? { onDelete: (option(rest, "on_delete") ?? "").replace(/^:/, "").replace("nullify", "set null") } : {}), span };
      statements.push({ kind: "alter", table: nameRef(table, spanIn(line, `"${table}"`)), columns: [], constraints: [fk], span });
      at += 1;
      continue;
    }
    if (added) {
      const [, table = "", parts = "", rest = ""] = added;
      const span = trimmed(line);
      const name = option(rest, "name")?.replaceAll('"', "");
      statements.push({ kind: "index", index: { ...(name ? { name: nameRef(name, span) } : {}), table: nameRef(table, spanIn(line, `"${table}"`)), parts: names(parts).map((part) => ({ text: part, span: spanIn(line, `"${part}"`), column: nameRef(part, spanIn(line, `"${part}"`)) })), unique: option(rest, "unique") === "true", span }, span });
      at += 1;
      continue;
    }
    if (!opens) {
      at += 1;
      continue;
    }
    const [, tableName = "", options = ""] = opens;
    const nameSpan = spanIn(line, `"${tableName}"`);
    const tableRef = nameRef(tableName, nameSpan);
    const columns: Column[] = [];
    const constraints: Constraint[] = [];
    const after: Statement[] = [];
    const idOption = option(options, "id");
    if (idOption !== "false") {
      const id = option(options, "primary_key")?.replaceAll('"', "") ?? "id";
      const span = trimmed(line);
      columns.push({ name: id, key: nameKey(id), type: idOption === ":uuid" ? (types.uuid?.[flavor] ?? "uuid") : (types.bigint?.[flavor] ?? "bigint"), params: [], notNull: true, span, nameSpan, typeSpan: nameSpan });
      constraints.push({ kind: "primaryKey", columns: [nameRef(id, nameSpan)], span });
    }
    let close = at + 1;
    for (; close < lines.length; close += 1) {
      const inner = lines[close] as Line;
      const text = inner.text.trim();
      if (text === "end") break;
      if (text === "" || text.startsWith("#")) continue;
      const index = indexLine.exec(inner.text);
      if (index) {
        const [, parts = "", rest = ""] = index;
        const span = trimmed(inner);
        const name = option(rest, "name")?.replaceAll('"', "");
        after.push({ kind: "index", index: { ...(name ? { name: nameRef(name, span) } : {}), table: tableRef, parts: names(parts).map((part) => ({ text: part, span: spanIn(inner, `"${part}"`), column: nameRef(part, spanIn(inner, `"${part}"`)) })), unique: option(rest, "unique") === "true", span }, span });
        continue;
      }
      if (/^\w+\.timestamps\b/.test(text)) {
        for (const stamp of ["created_at", "updated_at"]) columns.push({ name: stamp, key: nameKey(stamp), type: types.datetime?.[flavor] ?? "timestamp", params: flavor === "sqlite" ? [] : ["6"], notNull: true, span: trimmed(inner), nameSpan: trimmed(inner), typeSpan: trimmed(inner) });
        continue;
      }
      const column = columnLine.exec(inner.text);
      const known = column ? types[column[1] ?? ""] : undefined;
      if (!column || !known) {
        after.push({ kind: "unknown", text, span: trimmed(inner), reason: column ? `Margin cannot read the Rails column type ${column[1] ?? ""}.` : "Margin cannot read this line of the Rails schema." });
        continue;
      }
      const [, kind = "", name = "", rest = ""] = column;
      const limit = option(rest, "limit");
      const precision = option(rest, "precision");
      const scale = option(rest, "scale");
      const fallback = (kind === "datetime" || kind === "timestamp") && flavor !== "sqlite" ? ["6"] : [];
      const params = kind === "decimal" ? [precision, scale].filter((part): part is string => part !== undefined) : kind === "string" && limit !== undefined ? [limit] : (kind === "datetime" || kind === "timestamp") && precision !== undefined ? [precision] : fallback;
      const value = option(rest, "default");
      columns.push({
        name,
        key: nameKey(name),
        type: kind === "integer" && limit === "8" ? (types.bigint?.[flavor] ?? "bigint") : known[flavor],
        params,
        notNull: option(rest, "null") === "false",
        ...(value === undefined ? {} : { default: defaultOf(value) }),
        ...(option(rest, "array") === "true" ? { extra: "[]" } : {}),
        span: trimmed(inner),
        nameSpan: spanIn(inner, `"${name}"`),
        typeSpan: spanIn(inner, kind),
      });
    }
    const span = { from: line.from, to: (lines[Math.min(close, lines.length - 1)] ?? line).to };
    const table: Table = { name: tableName, key: nameKey(tableName), nameSpan, columns, constraints, span };
    statements.push({ kind: "table", table, span }, ...after);
    at = close + 1;
  }
  return statements;
}
