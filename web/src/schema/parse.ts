import { codeStatements } from "./code/index";
import { ormStatements } from "./orm";
import { readable, sqlBlocks } from "./blocks";
import type { Dialect } from "./dialects";
import { lex, type Token } from "./lexer";
import type { Column, Constraint, Index, IndexPart, NameKey, NameRef, SchemaModel, Span, Statement, Table } from "./model";

/** Thrown inside one statement, which then stays as written with this reason. */
class Unread extends Error {}

/** Unquoted names fold to lower case and quoted ones stay as written. `public` is the default schema. */
export function keyOf(parts: readonly Token[]): NameKey {
  // A quoted name with a dot in it keeps its quotes, so it never meets the qualified name it spells (M20-P3-2).
  const part = ({ kind, text }: Token): string => (kind !== "quoted" ? text.toLowerCase() : text.includes(".") ? `"${text.replaceAll('"', '""')}"` : text);
  const only = parts.length === 1 ? parts[0] : undefined;
  if (only) return part(only) as NameKey;
  const folded = parts.map(part);
  return (folded[0] === "public" && folded.length > 1 ? folded.slice(1) : folded).join(".") as NameKey;
}

class Cursor {
  readonly tokens: readonly Token[];
  readonly source: string;
  at = 0;

  constructor(tokens: readonly Token[], source: string) {
    this.tokens = tokens;
    this.source = source;
  }

  get done(): boolean {
    return this.at >= this.tokens.length;
  }

  get lastEnd(): number {
    return this.tokens[this.at - 1]?.to ?? 0;
  }

  peek(ahead = 0): Token | undefined {
    return this.tokens[this.at + ahead];
  }

  next(): Token {
    const token = this.tokens[this.at];
    if (!token) throw new Unread("The statement ends early.");
    this.at += 1;
    return token;
  }

  isWord(word: string, ahead = 0): boolean {
    return this.tokens[this.at + ahead]?.upper === word;
  }

  isPunct(text: string, ahead = 0): boolean {
    const token = this.peek(ahead);
    return token?.kind === "punct" && token.text === text;
  }

  /** Up to three words in a row. Plain arguments, since the parser tries this many times a column. */
  accept(first: string, second?: string, third?: string): boolean {
    if (this.tokens[this.at]?.upper !== first) return false;
    if (second === undefined) {
      this.at += 1;
      return true;
    }
    if (this.tokens[this.at + 1]?.upper !== second) return false;
    if (third === undefined) {
      this.at += 2;
      return true;
    }
    if (this.tokens[this.at + 2]?.upper !== third) return false;
    this.at += 3;
    return true;
  }

  acceptPunct(text: string): boolean {
    if (!this.isPunct(text)) return false;
    this.at += 1;
    return true;
  }

  expect(first: string, second?: string, third?: string): void {
    if (!this.accept(first, second, third)) throw new Unread(`Expected ${[first, second, third].filter(Boolean).join(" ")}.`);
  }

  expectPunct(text: string): void {
    if (!this.acceptPunct(text)) throw new Unread(`Expected ${text}.`);
  }

  private part(): Token {
    const token = this.next();
    if (token.kind !== "word" && token.kind !== "quoted") throw new Unread(`Expected a name, found ${token.text}.`);
    return token;
  }

  /** A name, with its schema when it has one. */
  name(): NameRef {
    const head = this.part();
    if (!this.isPunct(".")) return { name: head.kind === "quoted" && head.text.includes(".") ? `"${head.text.replaceAll('"', '""')}"` : head.text, key: keyOf([head]), span: { from: head.from, to: head.to } };
    const parts = [head];
    while (this.acceptPunct(".")) parts.push(this.part());
    const first = parts[0];
    const last = parts.at(-1);
    if (!first || !last) throw new Unread("Expected a name.");
    // A quoted part with a dot keeps its quotes in the name, so "a.b" never reads as a.b (M23-P3.3).
    return { name: parts.map(({ kind, text }) => (kind === "quoted" && text.includes(".") ? `"${text.replaceAll('"', '""')}"` : text)).join("."), key: keyOf(parts), span: { from: first.from, to: last.to } };
  }

  /** Skips a balanced group from its opening paren, and returns the inside as written. */
  group(): { text: string; from: number; to: number } {
    const open = this.next();
    if (open.text !== "(") throw new Unread("Expected (.");
    let depth = 1;
    let last = open;
    while (depth > 0) {
      if (this.done) throw new Unread("A ( is never closed.");
      last = this.next();
      if (last.kind === "punct" && last.text === "(") depth += 1;
      if (last.kind === "punct" && last.text === ")") depth -= 1;
    }
    return { text: this.source.slice(open.to, last.from).trim(), from: open.from, to: last.to };
  }

  /** Skips an array literal's brackets, whose commas belong to it. */
  private brackets(): number {
    let depth = 0;
    for (;;) {
      if (this.done) throw new Unread("A [ is never closed.");
      const token = this.next();
      if (token.kind === "punct" && token.text === "[") depth += 1;
      if (token.kind === "punct" && token.text === "]") depth -= 1;
      if (depth === 0) return token.to;
    }
  }

  /** Reads up to a stop at this depth, without taking it. */
  until(stop: (cursor: Cursor) => boolean): string {
    const start = this.peek()?.from;
    let end = start ?? 0;
    while (!this.done && !stop(this)) {
      if (this.isPunct("(")) end = this.group().to;
      else if (this.isPunct("[")) end = this.brackets();
      else end = this.next().to;
    }
    return start === undefined ? "" : this.source.slice(start, end);
  }

  list(): NameRef[] {
    this.expectPunct("(");
    const names: NameRef[] = [];
    do names.push(this.name());
    while (this.acceptPunct(","));
    this.expectPunct(")");
    return names;
  }
}

const clauseStart = new Set(["CONSTRAINT", "NOT", "NULL", "DEFAULT", "PRIMARY", "UNIQUE", "CHECK", "REFERENCES", "GENERATED", "COLLATE", "DEFERRABLE", "INITIALLY"]);
const atClause = (cursor: Cursor): boolean => clauseStart.has(cursor.peek()?.upper ?? "");
const atElementEnd = (cursor: Cursor): boolean => cursor.isPunct(",") || cursor.isPunct(")");

function referentialAction(cursor: Cursor): string {
  if (cursor.accept("SET", "NULL")) return "SET NULL";
  if (cursor.accept("SET", "DEFAULT")) return "SET DEFAULT";
  if (cursor.accept("NO", "ACTION")) return "NO ACTION";
  return cursor.next().text.toUpperCase();
}

function foreignKey(cursor: Cursor, name: NameRef | undefined, columns: readonly NameRef[], from: number): Constraint {
  cursor.expect("REFERENCES");
  const table = cursor.name();
  const refColumns = cursor.isPunct("(") ? cursor.list() : [];
  const constraint: Extract<Constraint, { kind: "foreignKey" }> = { kind: "foreignKey", columns, table, refColumns, span: { from, to: from } };
  if (name) constraint.name = name;
  for (;;) {
    if (cursor.accept("ON", "DELETE")) constraint.onDelete = referentialAction(cursor);
    else if (cursor.accept("ON", "UPDATE")) constraint.onUpdate = referentialAction(cursor);
    else if (cursor.accept("MATCH")) cursor.next();
    else if (cursor.accept("NOT", "DEFERRABLE")) constraint.deferrable = false;
    else if (cursor.accept("DEFERRABLE")) constraint.deferrable = true;
    else if (cursor.accept("INITIALLY")) cursor.next();
    else if (!cursor.accept("NOT", "VALID")) break;
  }
  constraint.span = { from, to: cursor.lastEnd };
  return constraint;
}

/** `NULLS [NOT] DISTINCT`, with where it was written. */
function nullsClause(cursor: Cursor): { nullsNotDistinct?: true; nullsNotDistinctSpan?: Span } {
  const from = cursor.peek()?.from ?? 0;
  if (cursor.accept("NULLS", "NOT", "DISTINCT")) return { nullsNotDistinct: true, nullsNotDistinctSpan: { from, to: cursor.lastEnd } };
  cursor.accept("NULLS", "DISTINCT");
  return {};
}

function constraintTail(cursor: Cursor): void {
  for (;;) {
    if (cursor.accept("NOT", "VALID") || cursor.accept("NO", "INHERIT") || cursor.accept("NOT", "DEFERRABLE") || cursor.accept("DEFERRABLE") || cursor.accept("NOT", "ENFORCED") || cursor.accept("ENFORCED")) continue;
    if (cursor.accept("INITIALLY")) cursor.next();
    else return;
  }
}

function tableConstraint(cursor: Cursor, mysql = false): Constraint {
  const from = cursor.peek()?.from ?? 0;
  const name = cursor.accept("CONSTRAINT") ? cursor.name() : undefined;
  const named = name ? { name } : {};
  if (cursor.accept("PRIMARY", "KEY")) {
    const columns = cursor.list();
    constraintTail(cursor);
    return { kind: "primaryKey", ...named, columns, span: { from, to: cursor.lastEnd } };
  }
  if (cursor.accept("UNIQUE")) {
    // MySQL writes CONSTRAINT x UNIQUE KEY with the index's own name, which then names it (M51.F2).
    const keyed = mysql && (cursor.accept("KEY") || cursor.accept("INDEX"));
    const own = keyed && !cursor.isPunct("(") ? cursor.name() : undefined;
    const nulls = nullsClause(cursor);
    const columns = cursor.list();
    constraintTail(cursor);
    return { kind: "unique", ...(own ? { name: own } : named), columns, ...nulls, span: { from, to: cursor.lastEnd } };
  }
  if (cursor.accept("CHECK")) {
    const expression = cursor.group().text;
    constraintTail(cursor);
    return { kind: "check", ...named, expression, span: { from, to: cursor.lastEnd } };
  }
  if (cursor.accept("FOREIGN", "KEY")) return foreignKey(cursor, name, cursor.list(), from);
  if (cursor.accept("EXCLUDE")) {
    const text = cursor.until(atElementEnd);
    return { kind: "exclude", ...named, text, span: { from, to: cursor.lastEnd } };
  }
  throw new Unread("A constraint Margin does not read.");
}

const tableConstraintStart = new Set(["CONSTRAINT", "PRIMARY", "FOREIGN", "UNIQUE", "CHECK", "EXCLUDE"]);

const twoWordTypes: readonly (readonly [string, string])[] = [
  ["DOUBLE", "PRECISION"],
  ["CHARACTER", "VARYING"],
  ["BIT", "VARYING"],
];

/** The parts of a type's parameters, split at commas outside quotes, so enum('a,b', 'c') holds two values. */
function topLevelParts(text: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let quote = "";
  for (let at = 0; at < text.length; at += 1) {
    const character = text[at];
    if (quote) {
      if (character === quote && text[at + 1] === quote) at += 1;
      else if (character === quote) quote = "";
    } else if (character === "'" || character === '"') quote = character;
    else if (character === ",") {
      parts.push(text.slice(start, at).trim());
      start = at + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

function columnType(cursor: Cursor): { type: string; params: string[]; span: Span } {
  const from = cursor.peek()?.from;
  if (from === undefined) throw new Unread("A column has no type.");
  const pair = twoWordTypes.find(([first, second]) => cursor.accept(first, second));
  let type = pair ? pair.join(" ").toLowerCase() : cursor.name().name;
  const params = cursor.isPunct("(") ? topLevelParts(cursor.group().text) : [];
  if (cursor.accept("WITH", "TIME", "ZONE")) type += " with time zone";
  else if (cursor.accept("WITHOUT", "TIME", "ZONE")) type += " without time zone";
  while (cursor.acceptPunct("[")) {
    if (cursor.peek()?.kind === "number") cursor.next();
    cursor.expectPunct("]");
    type += "[]";
  }
  return { type, params, span: { from, to: cursor.lastEnd } };
}

function column(cursor: Cursor, constraints: Constraint[]): Column {
  const self = cursor.name();
  const { type, params, span: typeSpan } = columnType(cursor);
  const read: Column = { name: self.name, key: self.key, type, params, notNull: false, span: self.span, nameSpan: self.span, typeSpan };
  const extra: string[] = [];
  while (!cursor.done && !atElementEnd(cursor)) {
    const from = cursor.peek()?.from ?? 0;
    const name = cursor.accept("CONSTRAINT") ? cursor.name() : undefined;
    const named = name ? { name } : {};
    if (cursor.accept("NOT", "NULL")) read.notNull = true;
    else if (cursor.accept("NULL")) continue;
    // MySQL's ON UPDATE CURRENT_TIMESTAMP follows a default and is no part of it (M51.1).
    // NULL also opens a clause, so DEFAULT NULL would read as no default at all.
    else if (cursor.accept("DEFAULT", "NULL")) read.default = "NULL";
    else if (cursor.accept("DEFAULT")) read.default = cursor.until((c) => atElementEnd(c) || atClause(c) || (c.isWord("ON") && c.isWord("UPDATE", 1)));
    else if (cursor.accept("PRIMARY", "KEY")) {
      read.notNull = true;
      constraints.push({ kind: "primaryKey", ...named, columns: [self], span: { from, to: cursor.lastEnd } });
    } else if (cursor.accept("UNIQUE")) {
      const nulls = nullsClause(cursor);
      constraints.push({ kind: "unique", ...named, columns: [self], ...nulls, span: { from, to: cursor.lastEnd } });
    } else if (cursor.accept("CHECK")) {
      const expression = cursor.group().text;
      cursor.accept("NO", "INHERIT");
      constraints.push({ kind: "check", ...named, expression, span: { from, to: cursor.lastEnd } });
    } else if (cursor.isWord("REFERENCES")) constraints.push(foreignKey(cursor, name, [self], from));
    else if (cursor.accept("COLLATE")) cursor.name();
    else if (cursor.accept("GENERATED")) {
      // BY DEFAULT here is no DEFAULT clause, so this reads to its end before the loop looks again.
      if (!cursor.accept("ALWAYS")) cursor.expect("BY", "DEFAULT");
      cursor.expect("AS");
      if (cursor.accept("IDENTITY")) {
        if (cursor.isPunct("(")) cursor.group();
      } else {
        cursor.group();
        if (!cursor.accept("STORED")) cursor.accept("VIRTUAL");
      }
      read.generated = cursor.source.slice(from, cursor.lastEnd);
    }
    else {
      // This first step always moves on, since a word that stops `until` can land here.
      const first = cursor.isPunct("(") ? cursor.source.slice(cursor.peek()?.from, cursor.group().to) : cursor.next().text;
      const rest = cursor.until((c) => atElementEnd(c) || atClause(c));
      extra.push(rest ? `${first} ${rest}` : first);
    }
  }
  if (extra.length > 0) read.extra = extra.join(" ");
  read.span = { from: self.span.from, to: cursor.lastEnd };
  return read;
}

/** `exclude` is no reserved word, so a column can have that name, and a constraint goes on with USING or a paren. */
function atTableConstraint(cursor: Cursor): boolean {
  const word = cursor.peek()?.upper ?? "";
  if (word === "EXCLUDE") return cursor.isWord("USING", 1) || cursor.isPunct("(", 1);
  return tableConstraintStart.has(word);
}

const indexKinds: ReadonlyMap<string, string> = new Map([
  ["FULLTEXT", "fulltext"],
  ["SPATIAL", "spatial"],
]);

/** A key MySQL writes inside its table: KEY, INDEX, UNIQUE KEY or INDEX, and FULLTEXT or SPATIAL with either or neither. */
function atInlineIndex(cursor: Cursor): boolean {
  const word = cursor.peek()?.upper ?? "";
  if (word === "KEY" || word === "INDEX" || indexKinds.has(word)) return true;
  return word === "UNIQUE" && (cursor.isWord("KEY", 1) || cursor.isWord("INDEX", 1));
}

/** One of MySQL's keys inside a table, as an index of that table, with its name when it has one. */
function inlineIndex(cursor: Cursor, table: NameRef): Statement {
  const from = cursor.peek()?.from ?? 0;
  const lead = cursor.next().upper ?? "";
  const method = indexKinds.get(lead);
  if (lead !== "KEY" && lead !== "INDEX" && !cursor.accept("KEY")) cursor.accept("INDEX");
  const name = cursor.isPunct("(") || cursor.isWord("USING") ? undefined : cursor.name();
  if (cursor.accept("USING")) cursor.next();
  cursor.expectPunct("(");
  const parts: IndexPart[] = [];
  do parts.push(indexPart(cursor, true));
  while (cursor.acceptPunct(","));
  cursor.expectPunct(")");
  // USING BTREE, COMMENT '...' and VISIBLE change nothing Margin checks.
  cursor.until(atElementEnd);
  const at = { from, to: cursor.lastEnd };
  const index: Index = { table, parts, unique: lead === "UNIQUE", span: at, ...(name ? { name } : {}), ...(method ? { method } : {}) };
  return { kind: "index", index, span: at };
}

function createTable(cursor: Cursor, span: Span, mysql: boolean): Statement[] {
  const ifNotExists = cursor.accept("IF", "NOT", "EXISTS");
  const self = cursor.name();
  const shape = { name: self.name, key: self.key, nameSpan: self.span, span, ...(ifNotExists ? { ifNotExists: true as const } : {}) };
  if (cursor.isWord("AS")) throw new Unread("A table built from a query.");
  if (cursor.accept("PARTITION", "OF")) {
    const table: Table = { ...shape, columns: [], constraints: [], options: `PARTITION OF ${cursor.until(() => false)}` };
    return [{ kind: "table", table, span }];
  }
  const columns: Column[] = [];
  const constraints: Constraint[] = [];
  const indexes: Statement[] = [];
  cursor.expectPunct("(");
  while (!cursor.isPunct(")")) {
    if (cursor.done) throw new Unread("A ( is never closed.");
    if (mysql && atInlineIndex(cursor)) indexes.push(inlineIndex(cursor, self));
    else if (atTableConstraint(cursor)) constraints.push(tableConstraint(cursor, mysql));
    else if (cursor.isWord("LIKE")) throw new Unread("A table copied with LIKE.");
    else columns.push(column(cursor, constraints));
    if (!cursor.acceptPunct(",")) break;
  }
  if (cursor.done) throw new Unread("A ( is never closed.");
  cursor.expectPunct(")");
  const options = cursor.until(() => false);
  const table: Table = { ...shape, columns, constraints };
  if (options) table.options = options;
  return [{ kind: "table", table, span }, ...indexes];
}

const indexTail = new Set(["ASC", "DESC", "NULLS", "FIRST", "LAST"]);

/** One entry of an index's list. A plain name, perhaps with an order, is a column, and anything else an expression. */
function indexPart(cursor: Cursor, prefixes = false): IndexPart {
  const from = cursor.peek()?.from ?? 0;
  const start = cursor.at;
  const text = cursor.until(atElementEnd);
  const span = { from, to: cursor.lastEnd };
  const first = cursor.tokens[start];
  const second = cursor.tokens[start + 1];
  // MySQL indexes the first characters of a column as name(10), which names the column (M51.F2).
  const prefixed = prefixes && second?.text === "(" && cursor.tokens[start + 2]?.kind === "number" && cursor.tokens[start + 3]?.text === ")" && (cursor.at === start + 4 || indexTail.has(cursor.tokens[start + 4]?.upper ?? ""));
  const plain = first && (first.kind === "word" || first.kind === "quoted") && (cursor.at === start + 1 || indexTail.has(second?.upper ?? "") || prefixed);
  return plain ? { text, span, column: { name: first.text, key: keyOf([first]), span: { from: first.from, to: first.to } } } : { text, span };
}

function createIndex(cursor: Cursor, unique: boolean, span: Span): Statement {
  cursor.accept("CONCURRENTLY");
  const ifNotExists = cursor.accept("IF", "NOT", "EXISTS");
  const name = cursor.isWord("ON") ? undefined : cursor.name();
  cursor.expect("ON");
  cursor.accept("ONLY");
  const table = cursor.name();
  const method = cursor.accept("USING") ? cursor.name().name : undefined;
  cursor.expectPunct("(");
  const parts: IndexPart[] = [];
  do parts.push(indexPart(cursor));
  while (cursor.acceptPunct(","));
  cursor.expectPunct(")");
  const index: Index = { table, parts, unique, span };
  if (ifNotExists) index.ifNotExists = true;
  if (name) index.name = name;
  if (method) index.method = method;
  if (cursor.accept("INCLUDE")) index.include = cursor.list();
  Object.assign(index, nullsClause(cursor));
  if (cursor.accept("WITH")) cursor.group();
  if (cursor.accept("TABLESPACE")) cursor.name();
  if (cursor.accept("WHERE")) index.where = cursor.until(() => false);
  if (!cursor.done) throw new Unread("More after the index than Margin reads.");
  return { kind: "index", index, span };
}

/** The value of a string token, by the way it was quoted. */
function stringValue(token: Token): string {
  const { text } = token;
  const dollar = /^(\$[^$]*\$)([\s\S]*)\1$/.exec(text);
  if (dollar) return dollar[2] ?? "";
  const inner = text.slice(text.indexOf("'") + 1, -1).replaceAll("''", "'");
  return /^[Ee]'/.test(text) ? inner.replace(/\\(.)/g, "$1") : inner;
}

function createType(cursor: Cursor, span: Span): Statement {
  const self = cursor.name();
  cursor.expect("AS", "ENUM");
  cursor.expectPunct("(");
  const values: string[] = [];
  if (!cursor.isPunct(")")) {
    do {
      const value = cursor.next();
      if (value.kind !== "string") throw new Unread("An enum value must be a string.");
      values.push(stringValue(value));
    } while (cursor.acceptPunct(","));
  }
  cursor.expectPunct(")");
  return { kind: "enum", name: self.name, key: self.key, nameSpan: self.span, values, span };
}

function create(cursor: Cursor, span: Span, mysql: boolean): Statement[] {
  cursor.expect("CREATE");
  if (cursor.isWord("GLOBAL") || cursor.isWord("LOCAL")) cursor.next();
  if (cursor.accept("TEMPORARY") || cursor.accept("TEMP") || cursor.accept("UNLOGGED") || cursor.isWord("TABLE")) {
    cursor.expect("TABLE");
    return createTable(cursor, span, mysql);
  }
  if (cursor.accept("UNIQUE", "INDEX")) return [createIndex(cursor, true, span)];
  if (cursor.accept("INDEX")) return [createIndex(cursor, false, span)];
  if (cursor.accept("TYPE")) return [createType(cursor, span)];
  throw new Unread("Margin does not read this statement yet.");
}

function alter(cursor: Cursor, span: Span): Statement {
  cursor.expect("ALTER", "TABLE");
  cursor.accept("IF", "EXISTS");
  cursor.accept("ONLY");
  const table = cursor.name();
  const columns: Column[] = [];
  const constraints: Constraint[] = [];
  do {
    if (!cursor.accept("ADD")) throw new Unread("Margin reads ADD only.");
    if (atTableConstraint(cursor)) constraints.push(tableConstraint(cursor));
    else {
      cursor.accept("COLUMN");
      cursor.accept("IF", "NOT", "EXISTS");
      columns.push(column(cursor, constraints));
    }
  } while (cursor.acceptPunct(","));
  if (!cursor.done) throw new Unread("More after the ALTER than Margin reads.");
  return { kind: "alter", table, columns, constraints, span };
}

function drop(cursor: Cursor, span: Span): Statement {
  cursor.expect("DROP");
  const what = cursor.accept("TABLE") ? "table" : cursor.accept("INDEX") ? "index" : cursor.accept("TYPE") ? "type" : undefined;
  if (!what) throw new Unread("Margin does not read this statement yet.");
  cursor.accept("CONCURRENTLY");
  cursor.accept("IF", "EXISTS");
  const names: NameRef[] = [];
  do names.push(cursor.name());
  while (cursor.acceptPunct(","));
  if (!cursor.accept("CASCADE")) cursor.accept("RESTRICT");
  if (!cursor.done) throw new Unread("More after the DROP than Margin reads.");
  return { kind: "drop", what, names, span };
}

function comment(cursor: Cursor, span: Span): Statement {
  cursor.expect("COMMENT", "ON");
  const targetFrom = cursor.peek()?.from ?? span.to;
  const target = cursor.until((c) => c.isWord("IS"));
  cursor.expect("IS");
  const value = cursor.next();
  if (value.kind !== "string") throw new Unread("A comment needs a string.");
  return { kind: "comment", target, targetFrom, text: stringValue(value), span };
}

const queryWords = new Set(["SELECT", "WITH", "INSERT", "UPDATE", "DELETE", "VALUES", "MERGE", "TABLE"]);

/** What mysqldump writes around a schema that holds none: a session setting, a database to use, and a table's lock. */
const sessionWords = new Set(["SET", "USE", "LOCK", "UNLOCK"]);

function statement(tokens: readonly Token[], source: string, span: Span, mysql: boolean): Statement[] {
  const cursor = new Cursor(tokens, source);
  const unread = (reason: string): Statement[] => [{ kind: "unknown", text: source.slice(span.from, span.to), span, reason }];
  if (tokens.some(({ open }) => open)) return unread("A string or name is never closed.");
  try {
    if (cursor.isWord("CREATE")) return create(cursor, span, mysql);
    if (cursor.isWord("ALTER") && cursor.isWord("TABLE", 1)) return [alter(cursor, span)];
    if (cursor.isWord("DROP")) return [drop(cursor, span)];
    if (cursor.isWord("COMMENT")) return [comment(cursor, span)];
    if (queryWords.has(tokens[0]?.upper ?? "")) return [{ kind: "query", text: source.slice(span.from, span.to), span }];
    if (mysql && sessionWords.has(tokens[0]?.upper ?? "")) return [{ kind: "remark", text: source.slice(span.from, span.to), span }];
  } catch (error) {
    if (error instanceof Unread) return unread(error.message);
    throw error;
  }
  return unread("Margin does not read this statement yet.");
}

/** Text between statements holds only comments and blanks, since the lexer gave it no tokens. */
function remark(source: string, from: number, to: number): Statement[] {
  const text = source.slice(from, to);
  const trimmed = text.trim();
  if (!trimmed) return [];
  const start = from + text.indexOf(trimmed);
  return [{ kind: "remark", text: trimmed, span: { from: start, to: start + trimmed.length } }];
}

/**
 * The statements from `from` to `to`, split on every semicolon. Outside a string a semicolon never
 * sits inside parens, so one missing ) costs one statement and not the rest of the block.
 */
export function parseStatements(source: string, from = 0, to = source.length, mysql = false): Statement[] {
  const tokens = lex(source, from, to, undefined, mysql);
  const found: Statement[] = [];
  let start = 0;
  let covered = from;
  const flush = (end: number, stop: number): void => {
    const first = tokens[start];
    if (first) {
      found.push(...remark(source, covered, first.from));
      found.push(...statement(tokens.slice(start, end), source, { from: first.from, to: stop }, mysql));
      covered = stop;
    }
    start = end + 1;
  };
  tokens.forEach((token, index) => {
    if (token.kind !== "punct" || token.text !== ";") return;
    // A lone semicolon ends nothing, so it joins the comments around it.
    if (index === start) start = index + 1;
    else flush(index, token.to);
  });
  const last = tokens.at(-1);
  if (last && start < tokens.length) flush(tokens.length, last.to);
  found.push(...remark(source, covered, to));
  return found;
}

/** Each table as the note leaves it. What an `ALTER TABLE` adds joins its table, wherever in the note it sits. */
function tablesOf(statements: readonly Statement[]): ReadonlyMap<NameKey, Table> {
  const tables = new Map<NameKey, Table>();
  for (const one of statements) {
    if (one.kind === "table" && !tables.has(one.table.key)) tables.set(one.table.key, one.table);
    if (one.kind === "drop" && one.what === "table") for (const { key } of one.names) tables.delete(key);
  }
  for (const one of statements) {
    if (one.kind !== "alter") continue;
    const table = tables.get(one.table.key);
    if (table) tables.set(one.table.key, { ...table, columns: [...table.columns, ...one.columns], constraints: [...table.constraints, ...one.constraints] });
  }
  return tables;
}

/** All of a note's ` ```sql ` blocks, as one schema in note order (SPEC "Schema blocks"). */
/**
 * The note's statements and tables. `code` adds the SQL strings of its code blocks, which only Review
 * reads, since they hold queries and no schema, and parsing a long block took the live check 33 ms (M36.F4).
 */
export function parseSchema(note: string, dialect: Dialect, options: { code?: boolean } = {}): SchemaModel {
  const text = readable(note);
  // ORM blocks and the SQL strings of code blocks read into the same statements as sql blocks, in note order (M36.2, M36.6).
  const statements = [...sqlBlocks(note).flatMap(({ from, to }) => parseStatements(text, from, to, dialect.id === "mysql")), ...ormStatements(note, dialect), ...(options.code ? codeStatements(note) : [])].sort((a, b) => a.span.from - b.span.from);
  return { dialect, statements, tables: tablesOf(statements) };
}
