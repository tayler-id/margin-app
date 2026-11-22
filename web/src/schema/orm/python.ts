import type { Dialect } from "../dialects";
import type { Column, Constraint, Index, Span, Statement, Table } from "../model";
import { type Line, linesOf, nameKey, nameRef, spanIn, trimmed } from "./lines";

// M36.3: Django models and SQLAlchemy declarative classes in a ```python block read into the schema
// model (D49), from Django's model field reference and SQLAlchemy's declarative mapping.

type Flavor = "postgresql" | "mysql" | "sqlite";

const flavorOf = (dialect: Dialect): Flavor => (dialect.id === "mysql" ? "mysql" : dialect.id === "sqlite" ? "sqlite" : "postgresql");

/** A varying string's SQL name in each dialect. */
const varying: Readonly<Record<Flavor, string>> = { postgresql: "character varying", mysql: "varchar", sqlite: "varchar" };

/** One statement of a class body: its text with continuation lines joined, and the lines it spans. */
interface Logical {
  text: string;
  first: Line;
  span: Span;
}

interface PyClass {
  name: string;
  bases: string;
  nameSpan: Span;
  span: Span;
  body: Logical[];
  /** The statements of a nested `class Meta:`. */
  meta: Logical[];
}

const depth = (text: string): number => [...text].reduce((sum, character) => sum + ("([{".includes(character) ? 1 : ")]}".includes(character) ? -1 : 0), 0);
const indent = (text: string): number => text.length - text.trimStart().length;

/** The block's top-level classes, each with its body's statements and its Meta's. */
function classesOf(note: string, from: number, to: number): PyClass[] {
  const lines = linesOf(note, from, to);
  const classes: PyClass[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at] as Line;
    const opens = /^class\s+(\w+)\s*\((.*)\)\s*:\s*$/.exec(line.text);
    if (!opens) {
      at += 1;
      continue;
    }
    const [, name = "", bases = ""] = opens;
    const found: PyClass = { name, bases, nameSpan: spanIn(line, name, 5), span: trimmed(line), body: [], meta: [] };
    let inMeta: number | undefined;
    at += 1;
    while (at < lines.length) {
      const inner = lines[at] as Line;
      if (inner.text.trim() !== "" && indent(inner.text) === 0) break;
      const text = inner.text.trim();
      if (text === "" || text.startsWith("#")) {
        at += 1;
        continue;
      }
      const level = indent(inner.text);
      if (inMeta !== undefined && level <= inMeta) inMeta = undefined;
      let joined = text;
      let last = inner;
      while (depth(joined) > 0 && at + 1 < lines.length) {
        at += 1;
        last = lines[at] as Line;
        joined += ` ${last.text.trim()}`;
      }
      found.span = { from: found.span.from, to: last.to };
      if (/^class\s+Meta\s*:/.test(text)) inMeta = level;
      else (inMeta !== undefined ? found.meta : found.body).push({ text: joined, first: inner, span: { from: trimmed(inner).from, to: last.to } });
      at += 1;
    }
    classes.push(found);
  }
  return classes;
}

/** A call's arguments split at its top-level commas, positional ones first, keyword ones by name. */
function argumentsOf(call: string): { positional: string[]; named: Map<string, string> } {
  const open = call.indexOf("(");
  const inside = open === -1 ? "" : call.slice(open + 1, call.lastIndexOf(")"));
  const parts: string[] = [];
  let level = 0;
  let quote: string | undefined;
  let current = "";
  for (const character of inside) {
    if (quote) {
      if (character === quote) quote = undefined;
    } else if (character === '"' || character === "'") quote = character;
    else if ("([{".includes(character)) level += 1;
    else if (")]}".includes(character)) level -= 1;
    if (character === "," && level === 0 && !quote) {
      parts.push(current.trim());
      current = "";
    } else current += character;
  }
  if (current.trim() !== "") parts.push(current.trim());
  const positional: string[] = [];
  const named = new Map<string, string>();
  for (const part of parts) {
    const keyword = /^(\w+)\s*=\s*([\s\S]*)$/.exec(part);
    if (keyword && !part.startsWith("=")) named.set(keyword[1] ?? "", keyword[2] ?? "");
    else positional.push(part);
  }
  return { positional, named };
}

const unquote = (text: string | undefined): string | undefined => (text === undefined ? undefined : /^["'](.*)["']$/.exec(text.trim())?.[1]);
const pythonDefault = (text: string): string => (text === "True" ? "true" : text === "False" ? "false" : text === "None" ? "null" : /^["'].*["']$/.test(text) ? `'${text.slice(1, -1).replaceAll("'", "''")}'` : text);
const deleteAction = (text: string | undefined): string | undefined => {
  const word = (text ?? "").replace(/^models\./, "").replace(/["']/g, "").toUpperCase();
  return ({ CASCADE: "cascade", PROTECT: "restrict", RESTRICT: "restrict", SET_NULL: "set null", SET_DEFAULT: "set default", "SET NULL": "set null", "SET DEFAULT": "set default", "NO ACTION": "no action" } as Record<string, string>)[word];
};

function column(name: string, type: string, params: string[], notNull: boolean, line: Logical, extra: Partial<Column> = {}): Column {
  return { name, key: nameKey(name), type, params, notNull, span: line.span, nameSpan: spanIn(line.first, name), typeSpan: line.span, ...extra };
}

function index(table: string, tableSpan: Span, columns: readonly string[], span: Span, unique = false): Statement {
  const parts = columns.map((one) => ({ text: one, span, column: nameRef(one, span) }));
  const made: Index = { table: nameRef(table, tableSpan), parts, unique, span };
  return { kind: "index", index: made, span };
}

/** Each Django field's SQL type and its params, from the field's arguments. */
function djangoType(field: string, named: ReadonlyMap<string, string>, flavor: Flavor): [string, string[]] | undefined {
  const length = (fallback: string): string[] => [named.get("max_length") ?? fallback];
  switch (field) {
    case "CharField": return [varying[flavor], length("255")];
    case "EmailField": return [varying[flavor], length("254")];
    case "SlugField": return [varying[flavor], length("50")];
    case "URLField": return [varying[flavor], length("200")];
    case "TextField": return ["text", []];
    case "IntegerField": case "PositiveIntegerField": case "AutoField": return [flavor === "mysql" ? "int" : "integer", []];
    case "BigIntegerField": case "PositiveBigIntegerField": case "BigAutoField": return ["bigint", []];
    case "SmallIntegerField": case "PositiveSmallIntegerField": case "SmallAutoField": return ["smallint", []];
    case "BooleanField": return ["boolean", []];
    case "DateField": return ["date", []];
    case "DateTimeField": return [flavor === "postgresql" ? "timestamp with time zone" : "datetime", flavor === "mysql" ? ["6"] : []];
    case "TimeField": return ["time", []];
    case "DecimalField": return [flavor === "mysql" ? "decimal" : "numeric", [named.get("max_digits"), named.get("decimal_places")].filter((part): part is string => part !== undefined)];
    case "FloatField": return [flavor === "mysql" ? "double" : "double precision", []];
    case "UUIDField": return [flavor === "postgresql" ? "uuid" : "char", flavor === "postgresql" ? [] : ["32"]];
    case "JSONField": return [flavor === "postgresql" ? "jsonb" : "json", []];
    case "BinaryField": return [flavor === "postgresql" ? "bytea" : "blob", []];
    default: return undefined;
  }
}

/** The statements of a ```python block's Django models, between `from` and `to` in the note. */
export function djangoStatements(note: string, from: number, to: number, dialect: Dialect): Statement[] {
  const flavor = flavorOf(dialect);
  const models = classesOf(note, from, to).filter(({ bases }) => /\bmodels\.Model\b|\bModel\b/.test(bases));
  const tableOf = new Map(models.map((model) => {
    const table = unquote(model.meta.map(({ text }) => /^db_table\s*=\s*(.+)$/.exec(text)?.[1]).find((one) => one !== undefined)) ?? model.name.toLowerCase();
    return [model.name, table];
  }));
  const statements: Statement[] = [];
  for (const model of models) {
    const table = tableOf.get(model.name) ?? model.name.toLowerCase();
    const columns: Column[] = [];
    const constraints: Constraint[] = [];
    const after: Statement[] = [];
    const fieldColumns = new Map<string, string>();
    for (const line of model.body) {
      const field = /^(\w+)\s*=\s*models\.(\w+)\s*\(/.exec(line.text);
      if (!field) continue;
      const [, name = "", kind = ""] = field;
      const { positional, named } = argumentsOf(line.text.slice(line.text.indexOf("models.")));
      const nullable = named.get("null") === "True";
      if (kind === "ForeignKey" || kind === "OneToOneField") {
        const target = (unquote(positional[0]) ?? positional[0] ?? "").split(".").at(-1) ?? "";
        const columnName = unquote(named.get("db_column")) ?? `${name}_id`;
        fieldColumns.set(name, columnName);
        columns.push(column(columnName, "bigint", [], !nullable, line));
        const onDelete = deleteAction(named.get("on_delete"));
        constraints.push({ kind: "foreignKey", columns: [nameRef(columnName, line.span)], table: nameRef(tableOf.get(target) ?? target.toLowerCase(), spanIn(line.first, target)), refColumns: [nameRef("id", line.span)], ...(onDelete === undefined ? {} : { onDelete }), span: line.span });
        if (kind === "OneToOneField") constraints.push({ kind: "unique", columns: [nameRef(columnName, line.span)], span: line.span });
        continue;
      }
      if (kind === "ManyToManyField") continue;
      const sql = djangoType(kind, named, flavor);
      if (!sql) {
        after.push({ kind: "unknown", text: line.text, span: line.span, reason: `Margin cannot read the Django field type ${kind}.` });
        continue;
      }
      const columnName = unquote(named.get("db_column")) ?? name;
      fieldColumns.set(name, columnName);
      const value = named.get("default");
      columns.push(column(columnName, sql[0], sql[1], !nullable, line, value === undefined || /^\w+\(|^lambda/.test(value) ? {} : { default: pythonDefault(value) }));
      if (named.get("primary_key") === "True") constraints.unshift({ kind: "primaryKey", columns: [nameRef(columnName, line.span)], span: line.span });
      if (named.get("unique") === "True") constraints.push({ kind: "unique", columns: [nameRef(columnName, line.span)], span: line.span });
      if (named.get("db_index") === "True") after.unshift(index(table, model.nameSpan, [columnName], line.span));
    }
    // Django adds a bigint id unless a field is the primary key.
    if (!constraints.some(({ kind }) => kind === "primaryKey")) {
      columns.unshift(column("id", "bigint", [], true, { text: model.name, first: { text: `class ${model.name}`, from: model.nameSpan.from - 6, to: model.nameSpan.to }, span: model.nameSpan }));
      constraints.unshift({ kind: "primaryKey", columns: [nameRef("id", model.nameSpan)], span: model.nameSpan });
    }
    const named = (field: string): string => fieldColumns.get(field) ?? field;
    for (const line of model.meta) {
      const together = /^unique_together\s*=\s*(.+)$/.exec(line.text)?.[1];
      if (together !== undefined) {
        const groups = [...together.matchAll(/\(([^()]*)\)/g)].map((match) => match[1] ?? "");
        for (const group of groups.length > 0 ? groups : [together]) {
          const fields = [...group.matchAll(/["'](\w+)["']/g)].map((match) => named(match[1] ?? ""));
          if (fields.length > 0) constraints.push({ kind: "unique", columns: fields.map((one) => nameRef(one, line.span)), span: line.span });
        }
      }
      const indexes = /^indexes\s*=\s*(.+)$/.exec(line.text)?.[1];
      for (const match of indexes ? indexes.matchAll(/fields\s*=\s*\[([^\]]*)\]/g) : []) {
        after.push(index(table, model.nameSpan, [...(match[1] ?? "").matchAll(/["'](\w+)["']/g)].map((one) => named(one[1] ?? "")), line.span));
      }
    }
    const made: Table = { name: table, key: nameKey(table), nameSpan: model.nameSpan, columns, constraints, span: model.span };
    statements.push({ kind: "table", table: made, span: model.span }, ...after);
  }
  return statements;
}

/** Each SQLAlchemy type's SQL type and params. */
function alchemyType(type: string, flavor: Flavor): [string, string[]] | undefined {
  const call = /^(\w+)\s*(?:\((.*)\))?$/.exec(type.trim());
  if (!call) return undefined;
  const [, name = "", inside = ""] = call;
  const args = inside.split(",").map((part) => part.trim()).filter((part) => part !== "" && !part.includes("="));
  switch (name) {
    case "Integer": return [flavor === "mysql" ? "int" : "integer", []];
    case "BigInteger": return ["bigint", []];
    case "SmallInteger": return ["smallint", []];
    case "String": case "Unicode": return [varying[flavor], args.slice(0, 1)];
    case "Text": case "UnicodeText": return ["text", []];
    case "Boolean": return ["boolean", []];
    case "Date": return ["date", []];
    case "DateTime": return [flavor === "postgresql" ? (/timezone\s*=\s*True/.test(inside) ? "timestamp with time zone" : "timestamp without time zone") : "datetime", []];
    case "Time": return ["time", []];
    case "Float": case "Double": return [flavor === "mysql" ? "double" : "double precision", []];
    case "Numeric": return [flavor === "mysql" ? "decimal" : "numeric", args.slice(0, 2)];
    case "LargeBinary": return [flavor === "postgresql" ? "bytea" : "blob", []];
    case "JSON": return [flavor === "postgresql" ? "json" : "json", []];
    case "Uuid": case "UUID": return [flavor === "postgresql" ? "uuid" : "char", flavor === "postgresql" ? [] : ["32"]];
    default: return undefined;
  }
}

/** A `Mapped[...]` annotation's type when mapped_column names none, and whether it may be None. */
function annotated(annotation: string, flavor: Flavor): { sql: [string, string[]] | undefined; optional: boolean } {
  let inner = annotation.trim();
  let optional = false;
  const wrapped = /^Optional\[(.*)\]$/.exec(inner);
  if (wrapped) {
    inner = wrapped[1] ?? "";
    optional = true;
  }
  if (/\|\s*None$/.test(inner)) {
    inner = inner.replace(/\s*\|\s*None$/, "");
    optional = true;
  }
  const python: Record<string, string> = { int: "Integer", str: "String", bool: "Boolean", float: "Float", bytes: "LargeBinary", date: "Date", datetime: "DateTime", "datetime.datetime": "DateTime", "datetime.date": "Date", Decimal: "Numeric", "decimal.Decimal": "Numeric", UUID: "Uuid", "uuid.UUID": "Uuid" };
  return { sql: alchemyType(python[inner] ?? inner, flavor), optional };
}

/** The statements of a ```python block's SQLAlchemy classes with `__tablename__`, between `from` and `to`. */
export function sqlalchemyStatements(note: string, from: number, to: number, dialect: Dialect): Statement[] {
  const flavor = flavorOf(dialect);
  const statements: Statement[] = [];
  for (const model of classesOf(note, from, to)) {
    const table = unquote(model.body.map(({ text }) => /^__tablename__\s*=\s*(.+)$/.exec(text)?.[1]).find((one) => one !== undefined));
    if (table === undefined) continue;
    const columns: Column[] = [];
    const constraints: Constraint[] = [];
    const after: Statement[] = [];
    for (const line of model.body) {
      const classic = /^(\w+)\s*=\s*Column\s*\(/.exec(line.text);
      const mapped = /^(\w+)\s*:\s*Mapped\[(.+?)\]\s*(?:=\s*(mapped_column\s*\(.*\)))?\s*$/.exec(line.text);
      if (!classic && !mapped) continue;
      const name = (classic ?? mapped)?.[1] ?? "";
      const call = classic ? line.text.slice(line.text.indexOf("Column")) : (mapped?.[3] ?? "");
      const { positional, named } = call === "" ? { positional: [], named: new Map<string, string>() } : argumentsOf(call);
      const args = [...positional];
      const columnName = unquote(args[0]) !== undefined ? (unquote(args.shift()) ?? name) : name;
      const key = args.find((arg) => /^ForeignKey\(/.test(arg));
      const typeArg = args.find((arg) => !/^ForeignKey\(/.test(arg));
      const fromAnnotation = mapped ? annotated(mapped[2] ?? "", flavor) : { sql: undefined, optional: false };
      const sql = typeArg !== undefined ? alchemyType(typeArg, flavor) : (fromAnnotation.sql ?? (key ? ([flavor === "mysql" ? "int" : "integer", []] as [string, string[]]) : undefined));
      if (!sql) {
        after.push({ kind: "unknown", text: line.text, span: line.span, reason: `Margin cannot read the SQLAlchemy type of ${name}.` });
        continue;
      }
      const primary = named.get("primary_key") === "True";
      const nullableArg = named.get("nullable");
      const notNull = nullableArg !== undefined ? nullableArg === "False" : primary || (mapped ? !fromAnnotation.optional : false);
      const value = named.get("default");
      columns.push(column(columnName, sql[0], sql[1], notNull, line, value === undefined || /^\w+\(|^lambda/.test(value) ? {} : { default: pythonDefault(value) }));
      if (primary) constraints.unshift({ kind: "primaryKey", columns: [nameRef(columnName, line.span)], span: line.span });
      if (named.get("unique") === "True") constraints.push({ kind: "unique", columns: [nameRef(columnName, line.span)], span: line.span });
      if (named.get("index") === "True") after.push(index(table, model.nameSpan, [columnName], line.span));
      if (key) {
        const { positional: target, named: options } = argumentsOf(key);
        const [refTable = "", refColumn = "id"] = (unquote(target[0]) ?? "").split(".");
        const onDelete = deleteAction(options.get("ondelete"));
        constraints.push({ kind: "foreignKey", columns: [nameRef(columnName, line.span)], table: nameRef(refTable, spanIn(line.first, refTable)), refColumns: [nameRef(refColumn, line.span)], ...(onDelete === undefined ? {} : { onDelete }), span: line.span });
      }
    }
    const made: Table = { name: table, key: nameKey(table), nameSpan: model.nameSpan, columns, constraints, span: model.span };
    statements.push({ kind: "table", table: made, span: model.span }, ...after);
  }
  return statements;
}
