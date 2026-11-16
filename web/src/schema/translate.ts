import { canonicalType, defaultDialect } from "./dialects";
import type { Column, Constraint, Index, NameKey, SchemaModel, Span, Table } from "./model";
import { parseSchema } from "./parse";

/** A database Margin can write a PostgreSQL schema for (M22.3). */
export type Target = "sqlite" | "mysql";

export const targetNames: Readonly<Record<Target, string>> = { sqlite: "SQLite", mysql: "MySQL" };

/** One thing the target lacks or Margin could not carry over, and the note lines it touched. */
export interface Loss {
  readonly what: string;
  readonly lines: readonly number[];
}

export interface Translation {
  readonly sql: string;
  readonly losses: readonly Loss[];
}

/** How one PostgreSQL type is written for a target. `why` is set when something is lost on the way. */
interface Mapped {
  readonly type: string;
  readonly why?: string;
}

const integers = new Set(["smallint", "integer", "bigint"]);
const serials: ReadonlyMap<string, string> = new Map([
  ["serial", "integer"],
  ["serial4", "integer"],
  ["bigserial", "bigint"],
  ["serial8", "bigint"],
  ["smallserial", "smallint"],
  ["serial2", "smallint"],
]);

const sized = (type: string, params: readonly string[]): string => (params.length > 0 ? `${type}(${params.join(", ")})` : type);

/** SQLite takes any word as a type and keeps one of five kinds of value, so each type goes to the kind that keeps its values whole. */
function sqliteType(type: string, params: readonly string[]): Mapped {
  const written = sized(type, params);
  if (/\[\]$/.test(type)) return { type: "TEXT", why: `${written} becomes TEXT, since SQLite has no arrays` };
  const base = canonicalType(type);
  if (integers.has(base)) return { type: "INTEGER" };
  if (base === "boolean") return { type: "INTEGER", why: "boolean becomes INTEGER, 0 or 1" };
  if (base === "numeric") return params.length > 0 ? { type: sized("NUMERIC", params), why: "SQLite reads a length or a size and does not hold values to it" } : { type: "NUMERIC" };
  if (base === "real" || base === "double precision") return { type: "REAL" };
  if (base === "text") return { type: "TEXT" };
  if (base === "character varying" || base === "character") {
    if (params.length === 0) return { type: "TEXT" };
    return { type: sized(base === "character" ? "CHAR" : "VARCHAR", params), why: "SQLite reads a length or a size and does not hold values to it" };
  }
  if (base === "bytea") return { type: "BLOB" };
  return { type: "TEXT", why: `${type} becomes TEXT` };
}

/** MySQL 8's own types. A text column in a key needs a length there, which `keyed` asks for. */
function mysqlType(type: string, params: readonly string[], keyed: boolean): Mapped {
  const written = sized(type, params);
  if (/\[\]$/.test(type)) return { type: "JSON", why: `${written} becomes JSON, since MySQL has no arrays` };
  const base = canonicalType(type);
  switch (base) {
    case "smallint":
      return { type: "SMALLINT" };
    case "integer":
      return { type: "INT" };
    case "bigint":
      return { type: "BIGINT" };
    case "boolean":
      return { type: "BOOLEAN" };
    case "numeric":
      // A bare DECIMAL is DECIMAL(10, 0) in MySQL, which would drop every fraction.
      return params.length > 0 ? { type: sized("DECIMAL", params) } : { type: "DECIMAL(65, 30)", why: "numeric with no size becomes DECIMAL(65, 30), the widest MySQL has" };
    case "real":
      return { type: "FLOAT" };
    case "double precision":
      return { type: "DOUBLE" };
    case "text":
      return keyed ? { type: "VARCHAR(255)", why: "text in a key becomes VARCHAR(255), since MySQL needs a length there" } : { type: "TEXT" };
    case "character varying":
      if (params.length > 0) return { type: sized("VARCHAR", params) };
      return keyed ? { type: "VARCHAR(255)", why: "varchar with no length in a key becomes VARCHAR(255), since MySQL needs a length there" } : { type: "TEXT" };
    case "character":
      return { type: sized("CHAR", params) };
    case "uuid":
      return { type: "CHAR(36)", why: "uuid becomes CHAR(36)" };
    case "json":
    case "jsonb":
      return { type: "JSON", ...(base === "jsonb" ? { why: "jsonb becomes JSON" } : {}) };
    case "bytea":
      return { type: "LONGBLOB" };
    case "date":
      return { type: "DATE" };
    case "time without time zone":
      return { type: "TIME(6)" };
    case "timestamp without time zone":
      return { type: "DATETIME(6)" };
    case "timestamp with time zone":
      return { type: "DATETIME(6)", why: `${type} becomes DATETIME(6), which holds no time zone` };
    default:
      return { type: keyed ? "VARCHAR(255)" : "TEXT", why: `${type} becomes ${keyed ? "VARCHAR(255)" : "TEXT"}` };
  }
}

/**
 * MySQL reads a backslash in a string as the start of an escape, where PostgreSQL and SQLite read
 * it as written, so MySQL's copy doubles each one (M22-P2.3). An E'...' string never gets here,
 * since `pgOnly` leaves out what holds one.
 */
function written(text: string, target: Target): string {
  return target === "mysql" ? text.replace(/'(?:[^']|'')*'/g, (literal) => literal.replaceAll("\\", "\\\\")) : text;
}

/** A default as the target can run it, or null when Margin cannot tell that it can. */
function defaultFor(text: string, target: Target, wrapped: boolean): string | null {
  // A cast on a literal says nothing the column's own type does not.
  const bare = text.trim().replace(/::\s*[A-Za-z_][\w ]*(?:\([\d, ]*\))?(?:\[\])*$/, "").trim();
  let value: string | null = null;
  if (/^[+-]?\d+(?:\.\d+)?$/.test(bare) || /^'(?:[^']|'')*'$/.test(bare) || /^(?:null|true|false)$/i.test(bare)) value = /^(?:null|true|false)$/i.test(bare) ? bare.toUpperCase() : bare;
  else if (/^(?:now\(\)|current_timestamp|transaction_timestamp\(\))$/i.test(bare)) return target === "mysql" ? "CURRENT_TIMESTAMP(6)" : "CURRENT_TIMESTAMP";
  else if (/^current_date$/i.test(bare)) return target === "mysql" ? "(CURRENT_DATE)" : "CURRENT_DATE";
  else if (/^gen_random_uuid\(\)$/i.test(bare) && target === "mysql") return "(UUID())";
  if (value === null) return null;
  // MySQL takes a default for TEXT, JSON and BLOB only as an expression in parentheses.
  return wrapped && value !== "NULL" ? `(${written(value, target)})` : written(value, target);
}

class Writer {
  private readonly found = new Map<string, Set<number>>();

  constructor(
    private readonly note: string,
    readonly target: Target,
  ) {}

  line(at: number): number {
    return this.note.slice(0, at).split("\n").length;
  }

  /** The note's own text from `from` to `to`. */
  text(from: number, to: number): string {
    return this.note.slice(from, to);
  }

  /** `what` may quote the note, and is printed after `--` on one line, so its line breaks are folded. */
  lose(what: string, span: Span): void {
    const said = what.replace(/\s+/g, " ");
    const lines = this.found.get(said) ?? new Set<number>();
    lines.add(this.line(span.from));
    this.found.set(said, lines);
  }

  losses(): Loss[] {
    // By the first line each touched. Two on one line stay in the order they were found, which is the order written.
    return [...this.found].map(([what, lines]) => ({ what, lines: [...lines].sort((a, b) => a - b) })).sort((a, b) => (a.lines[0] ?? 0) - (b.lines[0] ?? 0));
  }

  /** A name in the target's quotes. Every name is quoted, so a word the target keeps for itself is still a name. */
  name(text: string): string {
    return this.target === "mysql" ? `\`${text.replace(/`/g, "``")}\`` : `"${text.replace(/"/g, '""')}"`;
  }

  /** A table's name with no schema, which neither target has as PostgreSQL does. */
  table(text: string, span: Span): string {
    const parts = text.split(".");
    if (parts.length > 1) this.lose(`The schema ${parts.slice(0, -1).join(".")} is left out`, span);
    return this.name(parts.at(-1) ?? text);
  }
}

const here = (target: Target): string => targetNames[target];

function columnsOf(writer: Writer, table: Table, enums: ReadonlyMap<string, readonly string[]>, indexed: ReadonlySet<NameKey>): { lines: string[]; inlineKey: NameKey | null } {
  const { target } = writer;
  const primary = table.constraints.find((each): each is Extract<Constraint, { kind: "primaryKey" }> => each.kind === "primaryKey");
  // Every column a key or an index is made of. MySQL needs a length on a text column there.
  const keyed = new Set<NameKey>([...indexed, ...table.constraints.flatMap((each) => (each.kind === "primaryKey" || each.kind === "unique" || each.kind === "foreignKey" ? each.columns.map(({ key }) => key) : []))]);
  // MySQL lets a column count up by itself only as the first column of a key the table itself
  // declares. An index made after the table comes too late, which a real MySQL showed.
  const leading = new Set<NameKey>(table.constraints.flatMap((each) => ((each.kind === "primaryKey" || each.kind === "unique") && each.columns[0] ? [each.columns[0].key] : [])));
  const checks: string[] = [];
  let inlineKey: NameKey | null = null;
  const lines = table.columns.map((column: Column): string => {
    const lower = column.type.toLowerCase();
    const counts = serials.has(lower) || /\bas identity\b/i.test(column.generated ?? "");
    const type = serials.get(lower) ?? column.type;
    const values = enums.get(lower);
    const soleKey = primary?.columns.length === 1 && primary.columns[0]?.key === column.key;
    const name = writer.name(column.name);

    if (counts && target === "sqlite") {
      if (soleKey) {
        inlineKey = column.key;
        return `${name} INTEGER PRIMARY KEY AUTOINCREMENT`;
      }
      writer.lose("A column that counts up by itself does so in SQLite only as the table's one key column", column.span);
    }

    let mapped: Mapped;
    if (values) {
      if (target === "mysql") mapped = { type: `ENUM(${values.map((value) => written(`'${value.replace(/'/g, "''")}'`, target)).join(", ")})` };
      else {
        mapped = { type: "TEXT", why: `The enum ${column.type} becomes TEXT with a CHECK` };
        checks.push(`CHECK (${name} IN (${values.map((value) => `'${value.replace(/'/g, "''")}'`).join(", ")}))`);
      }
    } else mapped = target === "sqlite" ? sqliteType(type, column.params) : mysqlType(type, column.params, keyed.has(column.key));
    if (mapped.why) writer.lose(mapped.why, column.typeSpan);

    const parts = [name, mapped.type];
    if (column.notNull && !(target === "sqlite" && soleKey && counts)) parts.push("NOT NULL");
    if (counts && target === "mysql") {
      if (leading.has(column.key)) parts.push("AUTO_INCREMENT");
      else writer.lose("A column that counts up by itself must lead a key in MySQL, and this one does not", column.span);
    }
    // DEFAULT NULL is what a column has with no default at all.
    if (column.default !== undefined && !/^(?:null)?$/i.test(column.default.trim())) {
      const wrapped = target === "mysql" && /^(?:TEXT|JSON|LONGBLOB)$/.test(mapped.type);
      const value = defaultFor(column.default, target, wrapped);
      if (value === null) writer.lose(`DEFAULT ${column.default} is left out, since Margin cannot tell that ${here(target)} can run it`, column.span);
      else parts.push(`DEFAULT ${value}`);
    }
    if (column.generated && !/\bas identity\b/i.test(column.generated)) {
      const why = pgOnly(column.generated, target);
      if (why) writer.lose(`${column.generated} is left out, since it holds ${why}`, column.span);
      else parts.push(written(column.generated, target));
    }
    // M20's reader takes a column's COLLATE and keeps nothing of it, so the note's own words are asked.
    if (/\bcollate\b/i.test(writer.text(column.typeSpan.to, column.span.to))) writer.lose("COLLATE is left out", column.span);
    if (column.extra) writer.lose(`${column.extra} is left out`, column.span);
    return parts.join(" ");
  });
  return { lines: [...lines, ...checks], inlineKey };
}

function constraintsOf(writer: Writer, table: Table, inlineKey: NameKey | null): string[] {
  const { target } = writer;
  const names = (columns: readonly { name: string }[]): string => columns.map(({ name }) => writer.name(name)).join(", ");
  const named = (one: Constraint): string => (one.name ? `CONSTRAINT ${writer.name(one.name.name)} ` : "");
  return table.constraints.flatMap((one): string[] => {
    switch (one.kind) {
      case "primaryKey":
        // SQLite's counting column carries the key itself.
        return inlineKey !== null && one.columns.length === 1 && one.columns[0]?.key === inlineKey ? [] : [`${named(one)}PRIMARY KEY (${names(one.columns)})`];
      case "unique":
        if (one.nullsNotDistinct) writer.lose("NULLS NOT DISTINCT is left out", one.nullsNotDistinctSpan ?? one.span);
        return [`${named(one)}UNIQUE (${names(one.columns)})`];
      case "check":
        // Both targets refuse the whole table over a cast written PostgreSQL's way, or run a pattern or a || another way.
        const why = pgOnly(one.expression, target);
        if (why) {
          writer.lose(`CHECK (${one.expression}) is left out, since it holds ${why}`, one.span);
          return [];
        }
        return [`${named(one)}CHECK (${written(one.expression, target)})`];
      case "exclude":
        writer.lose("An EXCLUDE constraint is left out", one.span);
        return [];
      case "foreignKey": {
        const parts = [`${named(one)}FOREIGN KEY (${names(one.columns)}) REFERENCES ${writer.table(one.table.name, one.table.span)}`];
        if (one.refColumns.length > 0) parts.push(`(${names(one.refColumns)})`);
        if (one.onDelete) parts.push(`ON DELETE ${one.onDelete.toUpperCase()}`);
        if (one.onUpdate) parts.push(`ON UPDATE ${one.onUpdate.toUpperCase()}`);
        if (one.deferrable) {
          // The model keeps that a key can wait, and the note's words say whether it starts out waiting.
          if (target === "sqlite") parts.push(/\binitially\s+deferred\b/i.test(writer.text(one.span.from, one.span.to)) ? "DEFERRABLE INITIALLY DEFERRED" : "DEFERRABLE");
          else writer.lose("DEFERRABLE is left out, since MySQL checks a foreign key at once", one.span);
        }
        return [parts.join(" ")];
      }
    }
  });
}

/** What makes an expression PostgreSQL's alone for `target`, which would refuse it or run it another way (M22-P2.4), or null. */
function pgOnly(expression: string, target: Target): string | null {
  if (expression.includes("::")) return "a PostgreSQL cast";
  if (/~/.test(expression)) return "PostgreSQL's ~ pattern match";
  if (/\bilike\b/i.test(expression)) return "ILIKE";
  if (/\bsimilar\s+to\b/i.test(expression)) return "SIMILAR TO";
  if (target === "mysql" && expression.includes("||")) return "||, which MySQL reads as OR";
  // Each string with the word before it, left to right, so a quote inside a string is never a start.
  if ([...expression.matchAll(/([\w$]*)'(?:[^']|'')*'/g)].some(([, before]) => before === "E" || before === "e")) return "PostgreSQL's E'...' string";
  return null;
}

/** An index column's words after its name: ASC, DESC and NULLS FIRST or LAST kept, an operator class or a COLLATE left out and said so (M22-P3.6). */
function orderOf(writer: Writer, tail: string, span: Span): string {
  const words = tail.trim().split(/\s+/).filter(Boolean);
  const kept: string[] = [];
  for (let at = 0; at < words.length; at += 1) {
    const word = words[at] ?? "";
    const upper = word.toUpperCase();
    const following = words[at + 1] ?? "";
    if (upper === "ASC" || upper === "DESC") kept.push(upper);
    else if (upper === "NULLS" && /^(?:FIRST|LAST)$/i.test(following)) {
      kept.push(`NULLS ${following.toUpperCase()}`);
      at += 1;
    } else if (upper === "COLLATE") {
      writer.lose(`COLLATE ${following} is left out`, span);
      at += 1;
    } else writer.lose(`The operator class ${word} is left out`, span);
  }
  return kept.length === 0 ? "" : ` ${kept.join(" ")}`;
}

function indexOf(writer: Writer, index: Index, at: number): string {
  const { target } = writer;
  const table = writer.table(index.table.name, index.table.span);
  const columns = index.parts.map(({ text, column, span }) => {
    // A plain column keeps what follows its name, such as DESC. MySQL wants an expression in parentheses of its own.
    if (column) return writer.name(column.name) + orderOf(writer, writer.text(column.span.to, span.to), span);
    // M20's reader takes a column with an operator class for an expression. The class is PostgreSQL's alone.
    const classed = /^("(?:[^"]|"")+"|[A-Za-z_]\w*)\s+([A-Za-z_]\w*_ops)\b(.*)$/is.exec(text.trim());
    if (classed) {
      const named = classed[1] ?? "";
      writer.lose(`The operator class ${classed[2] ?? ""} is left out`, span);
      return writer.name(named.startsWith('"') ? named.slice(1, -1).replaceAll('""', '"') : named.toLowerCase()) + orderOf(writer, classed[3] ?? "", span);
    }
    writer.lose(`An index on an expression is copied as written, and ${here(target)} may not have what it calls`, span);
    return target === "mysql" ? `(${text})` : text;
  });
  // PostgreSQL names an index that has no name. Neither target does.
  const name = index.name?.name ?? `idx_${index.table.name.split(".").at(-1) ?? "table"}_${at}`;
  if (index.method && index.method.toLowerCase() !== "btree") writer.lose(`USING ${index.method} is left out`, index.span);
  if (index.include) writer.lose("INCLUDE is left out", index.span);
  if (index.nullsNotDistinct) writer.lose("NULLS NOT DISTINCT is left out", index.nullsNotDistinctSpan ?? index.span);
  const statement = `CREATE ${index.unique ? "UNIQUE " : ""}INDEX ${writer.name(name)} ON ${table} (${columns.join(", ")})`;
  if (index.where === undefined) return `${statement};`;
  if (target === "sqlite") {
    const why = pgOnly(index.where, target);
    if (why === null) return `${statement} WHERE ${index.where};`;
    writer.lose(`An index with a WHERE is left out as a comment, since its WHERE holds ${why}`, index.span);
    return `-- ${statement} WHERE ${index.where.replace(/\s+/g, " ")};`;
  }
  // Without its WHERE a unique index would refuse rows the original takes, so it is kept as a comment.
  writer.lose("An index with a WHERE is left out as a comment, since MySQL has no partial index", index.span);
  return `-- ${statement} WHERE ${index.where.replace(/\s+/g, " ")};`;
}

/**
 * The note's schema written for `target`, from PostgreSQL: each table as the note leaves it, with
 * what every `ALTER TABLE` adds folded in, then each index, and a list of what was lost on the
 * way. Null when the note holds no table and no index.
 */
export function translateSchema(note: string, target: Target): Translation | null {
  const model: SchemaModel = parseSchema(note, defaultDialect);
  const writer = new Writer(note, target);
  const enums = new Map<string, readonly string[]>();
  const indexed = new Map<NameKey, Set<NameKey>>();
  for (const one of model.statements) {
    if (one.kind === "enum") enums.set(one.name.toLowerCase(), one.values);
    if (one.kind !== "index") continue;
    const columns = indexed.get(one.index.table.key) ?? new Set<NameKey>();
    for (const { column } of one.index.parts) if (column) columns.add(column.key);
    indexed.set(one.index.table.key, columns);
  }
  const out: string[] = [];
  let unnamed = 0;
  for (const one of model.statements) {
    if (one.kind === "table") {
      const table = model.tables.get(one.table.key);
      // The first of its name since any drop is the one the note leaves, with every ALTER TABLE's additions.
      if (!table || table.span.from !== one.table.span.from) continue;
      const { lines, inlineKey } = columnsOf(writer, table, enums, indexed.get(table.key) ?? new Set());
      const body = [...lines, ...constraintsOf(writer, table, inlineKey)].map((line) => `  ${line}`).join(",\n");
      if (table.options) writer.lose(`${table.options} is left out`, table.span);
      out.push(`CREATE TABLE ${writer.table(table.name, table.nameSpan)} (\n${body}\n);`);
    } else if (one.kind === "index") {
      unnamed += one.index.name ? 0 : 1;
      out.push(indexOf(writer, one.index, unnamed));
    } else if (one.kind === "comment") writer.lose("COMMENT ON is left out", one.span);
    else if (one.kind === "unknown") writer.lose("A statement Margin could not read is left out", one.span);
    else if (one.kind === "query") writer.lose("A query is left out, since only the schema is copied", one.span);
  }
  return out.length === 0 ? null : { sql: out.join("\n\n"), losses: writer.losses() };
}

/** What goes on the clipboard: the losses as comments, then the SQL. */
export function copiedSchema({ sql, losses }: Translation, target: Target): string {
  const lines = (list: readonly number[]): string => `${list.length === 1 ? "line" : "lines"} ${list.join(", ")}`;
  const head = losses.length === 0 ? [`-- From PostgreSQL, for ${here(target)}. Nothing was lost.`] : [`-- From PostgreSQL, for ${here(target)}. ${losses.length} ${losses.length === 1 ? "thing" : "things"} changed or left out:`, ...losses.map(({ what, lines: at }) => `--   ${what} (${lines(at)}).`)];
  return `${head.join("\n")}\n\n${sql}\n`;
}
