import type { Dialect } from "../dialects";
import type { Column, Constraint, Index, NameRef, Span, Statement, Table } from "../model";
import { type Line, linesOf, nameKey, nameRef, spanIn, trimmed } from "./lines";

// M36.2: a ```prisma block's models and enums read into the schema model (D49), from Prisma's schema
// reference: a field is `name Type? @attributes`, a model's own rules are `@@attributes`.

/** Each Prisma scalar's column type in a dialect, before any `@db.` type replaces it. */
const scalars: Readonly<Record<string, Readonly<Record<"postgresql" | "mysql" | "sqlite", [string, ...string[]]>>>> = {
  String: { postgresql: ["text"], mysql: ["varchar", "191"], sqlite: ["text"] },
  Int: { postgresql: ["integer"], mysql: ["int"], sqlite: ["integer"] },
  BigInt: { postgresql: ["bigint"], mysql: ["bigint"], sqlite: ["integer"] },
  Boolean: { postgresql: ["boolean"], mysql: ["boolean"], sqlite: ["boolean"] },
  DateTime: { postgresql: ["timestamp", "3"], mysql: ["datetime", "3"], sqlite: ["datetime"] },
  Float: { postgresql: ["double precision"], mysql: ["double"], sqlite: ["real"] },
  Decimal: { postgresql: ["numeric", "65", "30"], mysql: ["decimal", "65", "30"], sqlite: ["decimal"] },
  Json: { postgresql: ["jsonb"], mysql: ["json"], sqlite: ["jsonb"] },
  Bytes: { postgresql: ["bytea"], mysql: ["longblob"], sqlite: ["blob"] },
};

/** A `@db.` native type's SQL name, where it is not the name in lower case. */
const nativeNames: Readonly<Record<string, string>> = { VarChar: "varchar", DoublePrecision: "double precision", JsonB: "jsonb", ByteA: "bytea", Timestamptz: "timestamptz", Timetz: "timetz", SmallInt: "smallint", BigInt: "bigint", VarBit: "varbit", UnsignedInt: "int unsigned" };

const actions: Readonly<Record<string, string>> = { Cascade: "cascade", SetNull: "set null", Restrict: "restrict", NoAction: "no action", SetDefault: "set default" };

const block = /^\s*(model|enum|view|type|datasource|generator)\s+(\w+)\s*\{\s*$/;
const field = /^\s*(\w+)\s+(Unsupported\("[^"]*"\)|\w+)(\[\])?(\?)?(.*)$/;

interface Field {
  name: string;
  column: string;
  type: string;
  list: boolean;
  optional: boolean;
  attributes: string;
  line: Line;
}

interface Model {
  name: string;
  table: string;
  fields: Field[];
  rules: Line[];
  unread: Statement[];
  nameSpan: Span;
  span: Span;
}

/** The text inside the first `( )` after `at`, with nested brackets kept. */
function argumentOf(text: string, at: number): string | undefined {
  const open = text.indexOf("(", at);
  if (open === -1) return undefined;
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    if (text[i] === ")") depth -= 1;
    if (depth === 0) return text.slice(open + 1, i);
  }
  return undefined;
}

function attribute(attributes: string, name: string): string | undefined {
  const at = attributes.search(new RegExp(`@${name}\\b`));
  if (at === -1) return undefined;
  const after = attributes.slice(at + name.length + 1);
  return after.startsWith("(") ? (argumentOf(attributes, at) ?? "") : "";
}

const quoted = (text: string): string | undefined => /^\s*"([^"]*)"/.exec(text)?.[1];
const listOf = (text: string): string[] => (/\[([^\]]*)\]/.exec(text)?.[1] ?? "").split(",").map((part) => part.trim()).filter((part) => part !== "");

/** A `@default`'s value as SQL writes it: a function as written, a string or an enum value in quotes. */
function defaultOf(value: string, enums: ReadonlySet<string>, type: string): string {
  const text = value.trim();
  if (/^".*"$/.test(text)) return `'${text.slice(1, -1).replaceAll("'", "''")}'`;
  if (enums.has(type) && /^\w+$/.test(text)) return `'${text}'`;
  return text;
}

function readModel(lines: readonly Line[], start: number, name: string, nameSpan: Span): { model: Model; next: number } {
  const model: Model = { name, table: name, fields: [], rules: [], unread: [], nameSpan, span: { from: lines[start]?.from ?? 0, to: lines[start]?.to ?? 0 } };
  let at = start + 1;
  for (; at < lines.length; at += 1) {
    const line = lines[at] as Line;
    const text = line.text.trim();
    if (text === "}") {
      model.span = { from: model.span.from, to: line.to };
      return { model, next: at + 1 };
    }
    if (text === "" || text.startsWith("//")) continue;
    if (text.startsWith("@@")) {
      const map = /^@@map\(/.test(text) ? quoted(argumentOf(text, 0) ?? "") : undefined;
      if (map !== undefined) model.table = map;
      else model.rules.push(line);
      continue;
    }
    const match = field.exec(line.text);
    if (!match) {
      model.unread.push({ kind: "unknown", text: line.text.trim(), span: trimmed(line), reason: "Margin cannot read this line of the Prisma schema." });
      continue;
    }
    const [, fieldName = "", type = "", list, optional, attributes = ""] = match;
    if (type.startsWith("Unsupported(")) {
      model.unread.push({ kind: "unknown", text: line.text.trim(), span: trimmed(line), reason: `Margin cannot read the Prisma type ${type}.` });
      continue;
    }
    const mapped = attribute(attributes, "map");
    model.fields.push({ name: fieldName, column: (mapped !== undefined ? quoted(mapped) : undefined) ?? fieldName, type, list: list !== undefined, optional: optional !== undefined, attributes, line });
  }
  return { model, next: at };
}

/** The statements a ```prisma block holds, between `from` and `to` in the note. */
export function prismaStatements(note: string, from: number, to: number, dialect: Dialect): Statement[] {
  const lines = linesOf(note, from, to);
  const models: Model[] = [];
  const enums: Statement[] = [];
  const enumNames = new Set<string>();
  let at = 0;
  while (at < lines.length) {
    const line = lines[at] as Line;
    const opens = block.exec(line.text);
    if (!opens) {
      at += 1;
      continue;
    }
    const [, kind = "", name = ""] = opens;
    const nameSpan = spanIn(line, name, line.text.indexOf(kind) + kind.length);
    if (kind === "model") {
      const { model, next } = readModel(lines, at, name, nameSpan);
      models.push(model);
      at = next;
      continue;
    }
    let close = at + 1;
    while (close < lines.length && (lines[close] as Line).text.trim() !== "}") close += 1;
    if (kind === "enum") {
      const values = lines.slice(at + 1, close).map(({ text }) => text.trim()).filter((text) => text !== "" && !text.startsWith("//") && !text.startsWith("@@")).map((text) => text.split(/\s+/)[0] ?? text);
      enums.push({ kind: "enum", name, key: nameKey(name), nameSpan, values, span: { from: line.from, to: (lines[close] ?? line).to } });
      enumNames.add(name);
    }
    at = close + 1;
  }
  const byName = new Map(models.map((model) => [model.name, model]));
  const flavor = dialect.id === "mysql" ? "mysql" : dialect.id === "sqlite" ? "sqlite" : "postgresql";
  const columnOf = (model: Model, fieldName: string): string => model.fields.find((one) => one.name === fieldName)?.column ?? fieldName;
  const statements: Statement[] = [...enums];
  for (const model of models) {
    const columns: Column[] = [];
    const constraints: Constraint[] = [];
    const tableRef = (span: Span): NameRef => nameRef(model.table, span);
    for (const one of model.fields) {
      const target = byName.get(one.type);
      if (target) {
        const relation = attribute(one.attributes, "relation");
        if (relation === undefined) continue;
        const fields = listOf(/fields:\s*(\[[^\]]*\])/.exec(relation)?.[1] ?? "");
        const references = listOf(/references:\s*(\[[^\]]*\])/.exec(relation)?.[1] ?? "");
        if (fields.length === 0) continue;
        const onDelete = actions[/onDelete:\s*(\w+)/.exec(relation)?.[1] ?? ""];
        const span = trimmed(one.line);
        constraints.push({
          kind: "foreignKey",
          columns: fields.map((name) => nameRef(columnOf(model, name), spanIn(one.line, name))),
          table: nameRef(target.table, spanIn(one.line, one.type)),
          refColumns: references.map((name) => nameRef(columnOf(target, name), spanIn(one.line, name, one.line.text.indexOf("references")))),
          ...(onDelete === undefined ? {} : { onDelete }),
          span,
        });
        continue;
      }
      if (one.list && !enumNames.has(one.type) && scalars[one.type] === undefined) continue;
      const native = /@db\.(\w+)(\(([^)]*)\))?/.exec(one.attributes);
      const nativeName = native?.[1];
      const base = scalars[one.type]?.[flavor];
      const [type, ...params]: string[] = nativeName !== undefined ? [nativeNames[nativeName] ?? nativeName.toLowerCase(), ...(native?.[3] ?? "").split(",").map((part) => part.trim()).filter((part) => part !== "")] : enumNames.has(one.type) ? [one.type] : (base ?? [one.type]);
      const value = attribute(one.attributes, "default");
      const span = trimmed(one.line);
      columns.push({
        name: one.column,
        key: nameKey(one.column),
        type: type ?? one.type,
        params,
        notNull: !one.optional,
        ...(value === undefined ? {} : { default: defaultOf(value, enumNames, one.type) }),
        ...(one.list ? { extra: "[]" } : {}),
        span,
        nameSpan: spanIn(one.line, one.name),
        typeSpan: spanIn(one.line, one.type, one.line.text.indexOf(one.name) + one.name.length),
      });
      if (attribute(one.attributes, "id") !== undefined) constraints.unshift({ kind: "primaryKey", columns: [nameRef(one.column, spanIn(one.line, one.name))], span });
      if (attribute(one.attributes, "unique") !== undefined) constraints.push({ kind: "unique", columns: [nameRef(one.column, spanIn(one.line, one.name))], span });
    }
    const indexes: Statement[] = [];
    for (const rule of model.rules) {
      const text = rule.text.trim();
      const names = listOf(argumentOf(text, 0) ?? "");
      const refs = names.map((name) => nameRef(columnOf(model, name), spanIn(rule, name)));
      const span = trimmed(rule);
      if (text.startsWith("@@id(")) constraints.unshift({ kind: "primaryKey", columns: refs, span });
      else if (text.startsWith("@@unique(")) constraints.push({ kind: "unique", columns: refs, span });
      else if (text.startsWith("@@index(")) {
        const index: Index = { table: tableRef(model.nameSpan), parts: refs.map((ref) => ({ text: ref.name, span: ref.span, column: ref })), unique: false, span };
        indexes.push({ kind: "index", index, span });
      }
    }
    const table: Table = { name: model.table, key: nameKey(model.table), nameSpan: model.nameSpan, columns, constraints, span: model.span };
    statements.push({ kind: "table", table, span: model.span }, ...indexes, ...model.unread);
  }
  return statements;
}
