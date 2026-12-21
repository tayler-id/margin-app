import { defaultDialect } from "./dialects";
import { lex } from "./lexer";
import type { Column, Constraint, Index, NameKey, SchemaModel, Span, Table } from "./model";
import { keyOf, parseSchema } from "./parse";
import type { Loss } from "./translate";

/** A schema written out for people or for another tool, and what was left out of it on the way. */
export interface Described {
  readonly text: string;
  readonly left: readonly Loss[];
}

type ForeignKey = Extract<Constraint, { kind: "foreignKey" }>;

/** What a format leaves out, by the note line each thing starts on. Two on one line stay in the order found. */
class Left {
  private readonly found = new Map<string, Set<number>>();

  constructor(private readonly note: string) {}

  /** `what` may quote the note, and is printed on one line of a comment, so its line breaks are folded. */
  out(what: string, span: Span): void {
    const said = what.replace(/\s+/g, " ");
    const lines = this.found.get(said) ?? new Set<number>();
    lines.add(this.note.slice(0, span.from).split("\n").length);
    this.found.set(said, lines);
  }

  list(): Loss[] {
    return [...this.found].map(([what, lines]) => ({ what, lines: [...lines].sort((a, b) => a - b) })).sort((a, b) => (a.lines[0] ?? 0) - (b.lines[0] ?? 0));
  }
}

/** What both formats read from the note: its tables as the note leaves them, in the order made, with their indexes and comments. */
interface Read {
  readonly note: string;
  readonly model: SchemaModel;
  readonly tables: readonly Table[];
  readonly indexes: ReadonlyMap<NameKey, readonly Index[]>;
  readonly tableNotes: ReadonlyMap<NameKey, string>;
  readonly columnNotes: ReadonlyMap<NameKey, ReadonlyMap<NameKey, string>>;
}

function read(note: string, left: Left): Read | null {
  const model = parseSchema(note, defaultDialect);
  const tables: Table[] = [];
  const indexes = new Map<NameKey, Index[]>();
  const tableNotes = new Map<NameKey, string>();
  const columnNotes = new Map<NameKey, Map<NameKey, string>>();
  for (const one of model.statements) {
    if (one.kind === "table") {
      const table = model.tables.get(one.table.key);
      if (table && table.span.from === one.table.span.from) tables.push(table);
    } else if (one.kind === "index") indexes.set(one.index.table.key, [...(indexes.get(one.index.table.key) ?? []), one.index]);
    else if (one.kind === "comment") {
      // COMMENT ON TABLE name, or COMMENT ON COLUMN table.column. The names are read as the parser reads any name.
      const [kind, ...names] = lex(one.target).filter((token) => token.kind === "word" || token.kind === "quoted");
      const what = kind?.kind === "word" ? kind.text.toUpperCase() : "";
      // Each format folds a comment's line breaks where it writes it.
      const { text } = one;
      const column = names.at(-1);
      if (what === "TABLE" && names.length > 0) tableNotes.set(keyOf(names), text);
      else if (what === "COLUMN" && names.length > 1 && column) columnNotes.set(keyOf(names.slice(0, -1)), new Map([...(columnNotes.get(keyOf(names.slice(0, -1))) ?? []), [keyOf([column]), text]]));
      else left.out("A comment on something other than a table or a column is left out", one.span);
    } else if (one.kind === "query") left.out("A query is left out", one.span);
    else if (one.kind === "unknown") left.out("A statement Margin could not read is left out", one.span);
  }
  return tables.length === 0 ? null : { note, model, tables, indexes, tableNotes, columnNotes };
}

const keysOf = (columns: readonly { key: NameKey }[]): ReadonlySet<NameKey> => new Set(columns.map(({ key }) => key));

/** What a column says that neither format holds. M20's reader takes a COLLATE and keeps nothing of it, so the note's own words are asked. */
function unread(note: string, left: Left, column: Column): void {
  if (/\bcollate\b/i.test(note.slice(column.typeSpan.to, column.span.to))) left.out("COLLATE is left out", column.span);
  if (column.extra) left.out(`${column.extra} is left out`, column.span);
}
const counts = (column: Column): boolean => /^(?:small|big)?serial\d?$/i.test(column.type) || /\bas identity\b/i.test(column.generated ?? "");

/** Whether a foreign key's own columns hold one row each, and whether every one of them must have a value. */
function shapeOf(table: Table, key: ForeignKey): { one: boolean; must: boolean } {
  const own = keysOf(key.columns);
  const primary = keysOf(table.constraints.flatMap((each) => (each.kind === "primaryKey" ? each.columns : [])));
  const notNull = keysOf(table.columns.filter((column) => column.notNull));
  const sets = table.constraints.flatMap((each) => (each.kind === "primaryKey" || each.kind === "unique" ? [keysOf(each.columns)] : []));
  return { one: sets.some((set) => set.size > 0 && [...set].every((column) => own.has(column))), must: key.columns.every((column) => notNull.has(column.key) || primary.has(column.key)) };
}

// DBML, as https://dbml.dbdiagram.io/docs/ writes it. Where that page is silent, the line says so.

const plain = /^[A-Za-z_]\w*$/;
/** A name bare, or in double quotes, which is DBML's quoting for a name. It has no way to write a double quote inside one. */
const dbmlName = (name: string): string => (plain.test(name) ? name : `"${name.replace(/"/g, "'")}"`);
const dbmlTable = (name: string): string => name.split(".").map(dbmlName).join(".");
const quoteLost = "A double quote in a name is written as a single quote, since DBML has no way to write one";
/** A string in DBML's single quotes, with its two escapes. */
const dbmlString = (text: string): string => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\s+/g, " ")}'`;

function dbmlDefault(text: string): string | null {
  const bare = text.trim();
  if (/^\d+(?:\.\d+)?$/.test(bare)) return bare;
  if (/^'(?:[^']|'')*'$/.test(bare)) return dbmlString(bare.slice(1, -1).replace(/''/g, "'"));
  if (/^(?:true|false|null)$/i.test(bare)) return bare.toLowerCase();
  // Anything else is an expression, which DBML writes in backticks and cannot hold a backtick in.
  return bare.includes("`") ? null : `\`${bare}\``;
}

function dbmlColumn(read: Read, left: Left, table: Table, column: Column): string {
  const primary = table.constraints.find((each) => each.kind === "primaryKey");
  const alone = table.constraints.some((each) => each.kind === "unique" && !each.name && each.columns.length === 1 && each.columns[0]?.key === column.key);
  const written = column.params.length > 0 ? `${column.type}(${column.params.join(",")})` : column.type;
  if (/\[\]$/.test(column.type)) left.out("An array type is written in quotes, which DBML's documentation does not cover", column.typeSpan);
  const type = /^[A-Za-z_]\w*(?:\(\d+(?:,\d+)*\))?$/.test(written) ? written : `"${written.replace(/"/g, "'")}"`;
  const pk = primary?.kind === "primaryKey" && primary.columns.length === 1 && primary.columns[0]?.key === column.key;
  const settings: string[] = [];
  if (pk) settings.push("pk");
  else if (column.notNull) settings.push("not null");
  if (alone) settings.push("unique");
  if (counts(column)) settings.push("increment");
  if (column.default !== undefined && column.default.trim() !== "") {
    const value = dbmlDefault(column.default);
    if (value === null) left.out(`DEFAULT ${column.default} is left out, since DBML cannot hold a backtick in an expression`, column.span);
    else settings.push(`default: ${value}`);
  }
  if (column.generated && !/\bas identity\b/i.test(column.generated)) left.out(`${column.generated} is left out`, column.span);
  unread(read.note, left, column);
  if (column.name.includes('"')) left.out(quoteLost, column.nameSpan);
  const note = read.columnNotes.get(table.key)?.get(column.key);
  if (note !== undefined) settings.push(`note: ${dbmlString(note)}`);
  return `  ${dbmlName(column.name)} ${type}${settings.length > 0 ? ` [${settings.join(", ")}]` : ""}`;
}

function dbmlIndexes(read: Read, left: Left, table: Table): string[] {
  const lines: string[] = [];
  const list = (columns: readonly { name: string }[]): string => `(${columns.map(({ name }) => dbmlName(name)).join(", ")})`;
  for (const one of table.constraints) {
    if (one.kind === "primaryKey" && one.columns.length > 1) lines.push(`${list(one.columns)} [pk]`);
    if (one.kind !== "unique") continue;
    if (one.nullsNotDistinct) left.out("NULLS NOT DISTINCT is left out", one.nullsNotDistinctSpan ?? one.span);
    // One column with no name of its own is the column's own setting.
    if (one.columns.length === 1 && !one.name) continue;
    lines.push(`${one.columns.length === 1 ? dbmlName(one.columns[0]?.name ?? "") : list(one.columns)} [${["unique", ...(one.name ? [`name: ${dbmlString(one.name.name)}`] : [])].join(", ")}]`);
  }
  for (const index of read.indexes.get(table.key) ?? []) {
    if (index.where !== undefined) {
      left.out("An index with a WHERE is left out", index.span);
      continue;
    }
    let sorted = false;
    let unwritable = false;
    const parts = index.parts.map(({ text, column, span }) => {
      const after = column ? read.note.slice(column.span.to, span.to) : text;
      const descending = /\bdesc\s*$/i.test(after);
      sorted ||= descending;
      if (column) return `${dbmlName(column.name)}${descending ? " [desc]" : ""}`;
      const expression = text.replace(/\s+(?:asc|desc)\s*$/i, "");
      unwritable ||= expression.includes("`");
      return `\`${expression}\`${descending ? " [desc]" : ""}`;
    });
    if (unwritable) {
      left.out("An index on an expression with a backtick is left out", index.span);
      continue;
    }
    const settings: string[] = [];
    if (index.unique) settings.push("unique");
    const method = index.method?.toLowerCase();
    if (method === "hash") settings.push("type: hash");
    else if (method !== undefined && method !== "btree") left.out(`USING ${index.method} is left out, since DBML has btree and hash`, index.span);
    if (index.name) settings.push(`name: ${dbmlString(index.name.name)}`);
    if (index.include) left.out("INCLUDE is left out", index.span);
    if (index.nullsNotDistinct) left.out("NULLS NOT DISTINCT is left out", index.nullsNotDistinctSpan ?? index.span);
    // One plain column stands bare. A sort order, an expression or more than one part goes in parentheses.
    const bare = index.parts.length === 1 && index.parts[0]?.column && !sorted;
    lines.push(`${bare ? parts[0] : `(${parts.join(", ")})`}${settings.length > 0 ? ` [${settings.join(", ")}]` : ""}`);
  }
  return lines;
}

/** The note's schema as DBML (M22.4), or null when the note holds no table. */
export function dbmlOf(note: string): Described | null {
  const left = new Left(note);
  const found = read(note, left);
  if (!found) return null;
  const blocks: string[] = [];
  for (const one of found.model.statements) {
    if (one.kind !== "enum") continue;
    blocks.push([`enum ${dbmlTable(one.name)} {`, ...one.values.map((value) => `  ${dbmlName(value)}`), "}"].join("\n"));
  }
  const refs: string[] = [];
  for (const table of found.tables) {
    const name = dbmlTable(table.name);
    if (!plain.test(table.name.split(".").at(-1) ?? "")) left.out("A table's name is written in quotes, which DBML's documentation shows for a column only", table.nameSpan);
    if (table.name.includes('"')) left.out(quoteLost, table.nameSpan);
    const body = [table.columns.map((column) => dbmlColumn(found, left, table, column)).join("\n")];
    const indexes = dbmlIndexes(found, left, table);
    if (indexes.length > 0) body.push(["  indexes {", ...indexes.map((line) => `    ${line}`), "  }"].join("\n"));
    const checks: string[] = [];
    for (const one of table.constraints) {
      if (one.kind === "exclude") left.out("An EXCLUDE constraint is left out", one.span);
      if (one.kind !== "check") continue;
      if (one.expression.includes("`")) left.out("A CHECK with a backtick in it is left out", one.span);
      else checks.push(`    \`${one.expression}\`${one.name ? ` [name: ${dbmlString(one.name.name)}]` : ""}`);
    }
    if (checks.length > 0) body.push(["  checks {", ...checks, "  }"].join("\n"));
    const tableNote = found.tableNotes.get(table.key);
    if (tableNote !== undefined) body.push(`  Note: ${dbmlString(tableNote)}`);
    if (table.options) left.out(`${table.options} is left out`, table.span);
    blocks.push(`Table ${name} {\n${body.filter((part) => part !== "").join("\n\n")}\n}`);

    for (const key of table.constraints) {
      if (key.kind !== "foreignKey") continue;
      const parent = found.model.tables.get(key.table.key);
      // A reference with no column goes to the table's primary key, which DBML has to be told.
      const target = key.refColumns.length > 0 ? key.refColumns : (parent?.constraints.find((each) => each.kind === "primaryKey")?.columns ?? []);
      if (target.length === 0) {
        left.out(`A reference to ${key.table.name} is left out, since DBML needs the column it points at`, key.span);
        continue;
      }
      if (key.deferrable) left.out("DEFERRABLE is left out", key.span);
      const side = (tableName: string, columns: readonly { name: string }[]): string => `${dbmlTable(tableName)}.${columns.length === 1 ? dbmlName(columns[0]?.name ?? "") : `(${columns.map(({ name: each }) => dbmlName(each)).join(", ")})`}`;
      const child = side(table.name, key.columns);
      const other = side(parent?.name ?? key.table.name, target);
      const { one, must } = shapeOf(table, key);
      // Many to one reads child > parent. One to one reads parent - child, since DBML takes the second side as the key's. A ? marks the parent's side as one that may be absent.
      const line = one ? `${other} ${must ? "" : "?"}- ${child}` : `${child} >${must ? "" : "?"} ${other}`;
      const settings = [key.onDelete ? `delete: ${key.onDelete.toLowerCase()}` : "", key.onUpdate ? `update: ${key.onUpdate.toLowerCase()}` : ""].filter((each) => each !== "");
      refs.push(`Ref${key.name ? ` ${dbmlName(key.name.name)}` : ""}: ${line}${settings.length > 0 ? ` [${settings.join(", ")}]` : ""}`);
    }
  }
  if (refs.length > 0) blocks.push(refs.join("\n"));
  return { text: blocks.join("\n\n"), left: left.list() };
}

// The data dictionary.

/** Text in a Markdown table's cell: one line, with a pipe escaped. */
const cell = (text: string): string => text.replace(/\s+/g, " ").trim().replace(/\|/g, "\\|");
/** A code span with a run of backticks longer than any inside, so a backtick in a default does not end it (M22-P3.5). */
const code = (text: string): string => {
  if (text.trim() === "") return "";
  const inside = cell(text);
  const run = "`".repeat(Math.max(0, ...(inside.match(/`+/g) ?? []).map((one) => one.length)) + 1);
  return run.length === 1 ? `\`${inside}\`` : `${run} ${inside} ${run}`;
};
/** A table's comment as a paragraph: a pipe stays a pipe, and what would start a heading, a list or a quote is escaped (M22-P3.5). */
const paragraph = (text: string): string => text.replace(/\s+/g, " ").trim().replace(/^([#>+*=-]|\d+[.)])/, "\\$1");

/** The note's schema as a data dictionary, one Markdown table for each table (M22.4), or null when the note holds no table. */
export function dictionaryOf(note: string): Described | null {
  const left = new Left(note);
  const found = read(note, left);
  if (!found) return null;
  for (const one of found.model.statements) if (one.kind === "enum") left.out("The values of an enum are left out", one.span);
  const sections = found.tables.map((table) => {
    const primary = keysOf(table.constraints.flatMap((each) => (each.kind === "primaryKey" ? each.columns : [])));
    const names = (columns: readonly { name: string }[]): string => columns.map(({ name }) => name).join(", ");
    for (const one of table.constraints) {
      if (one.kind === "check") left.out("A CHECK is left out", one.span);
      if (one.kind === "exclude") left.out("An EXCLUDE constraint is left out", one.span);
      if (one.kind === "foreignKey" && (one.onDelete || one.onUpdate)) left.out("What a reference does on delete or update is left out", one.span);
      if (one.kind === "foreignKey" && one.deferrable) left.out("DEFERRABLE is left out", one.span);
    }
    for (const index of found.indexes.get(table.key) ?? []) left.out("An index is left out", index.span);
    const rows = table.columns.map((column) => {
      const keys: string[] = [];
      if (primary.has(column.key)) keys.push("PK");
      // The primary key, then each unique constraint, then each reference, whatever order the table wrote them in.
      const holds = (one: Constraint): boolean => "columns" in one && one.columns.some(({ key }) => key === column.key);
      for (const one of table.constraints) if (one.kind === "unique" && holds(one)) keys.push(one.columns.length === 1 ? "UK" : `UK (${names(one.columns)})`);
      for (const one of table.constraints) {
        if (one.kind === "foreignKey" && holds(one)) keys.push(`FK ${one.table.name}${one.refColumns.length === 0 ? "" : one.refColumns.length === 1 ? `.${one.refColumns[0]?.name ?? ""}` : ` (${names(one.refColumns)})`}`);
      }
      unread(found.note, left, column);
      const type = column.params.length > 0 ? `${column.type}(${column.params.join(", ")})` : column.type;
      const cells = [cell(column.name), cell(type), column.notNull || primary.has(column.key) ? "no" : "yes", code(column.default ?? column.generated ?? ""), cell(keys.join(", ")), cell(found.columnNotes.get(table.key)?.get(column.key) ?? "")];
      return `| ${cells.join(" | ")} |`;
    });
    const tableNote = found.tableNotes.get(table.key);
    return [`## ${cell(table.name)}`, "", ...(tableNote === undefined ? [] : [paragraph(tableNote), ""]), "| Column | Type | Null | Default | Keys | Comment |", "| --- | --- | --- | --- | --- | --- |", ...rows].join("\n");
  });
  return { text: sections.join("\n\n"), left: left.list() };
}

/** What goes on the clipboard: what was left out, in the format's own comments, then the text. */
export function copiedDescription({ text, left }: Described, format: "dbml" | "dictionary"): string {
  const at = (lines: readonly number[]): string => `${lines.length === 1 ? "line" : "lines"} ${lines.join(", ")}`;
  const things = `${left.length} ${left.length === 1 ? "thing" : "things"}`;
  if (format === "dbml") {
    const head = left.length === 0 ? ["// From the note's SQL, as DBML. Nothing was left out."] : [`// From the note's SQL, as DBML. ${things} changed or left out:`, ...left.map(({ what, lines }) => `//   ${what} (${at(lines)}).`)];
    return `${head.join("\n")}\n\n${text}\n`;
  }
  // A dictionary is prose for people, so nothing leads it unless something was left out.
  if (left.length === 0) return `${text}\n`;
  // A --> in the note's own words would end the comment there, and the rest would show as text.
  return `<!-- From the note's SQL. ${things} left out:\n${left.map(({ what, lines }) => `  ${what.replace(/-->/g, "-- >")} (${at(lines)}).`).join("\n")}\n-->\n\n${text}\n`;
}
