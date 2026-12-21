import { lex, type Token } from "./lexer.ts";

export interface Span { from: number; to: number }
export interface Column { name: string; type: string; params: readonly string[]; notNull: boolean; default?: string; extra?: string; span: Span; nameSpan: Span; typeSpan: Span }
export type Constraint =
  | { kind: "primaryKey"; name?: string; columns: readonly string[]; span: Span }
  | { kind: "foreignKey"; name?: string; columns: readonly string[]; table: string; refColumns: readonly string[]; onDelete?: string; onUpdate?: string; deferrable?: boolean; span: Span }
  | { kind: "unique"; name?: string; columns: readonly string[]; nullsNotDistinct?: boolean; span: Span }
  | { kind: "check"; name?: string; expression: string; span: Span }
  | { kind: "exclude"; name?: string; text: string; span: Span };
export interface Table { name: string; columns: readonly Column[]; constraints: readonly Constraint[]; options?: string; span: Span; nameSpan: Span }
export interface Index { name?: string; table: string; columns: readonly string[]; unique: boolean; where?: string; method?: string; include?: readonly string[]; nullsNotDistinct?: boolean; span: Span }
export type Statement =
  | { kind: "table"; table: Table; span: Span }
  | { kind: "index"; index: Index; span: Span }
  | { kind: "addConstraint"; table: string; constraint: Constraint; span: Span }
  | { kind: "enum"; name: string; values: readonly string[]; span: Span }
  | { kind: "comment"; target: string; text: string; span: Span }
  | { kind: "query"; text: string; span: Span }
  | { kind: "unknown"; text: string; span: Span; reason: string };

class Unread extends Error {}

class Cursor {
  tokens: readonly Token[];
  source: string;
  at = 0;

  constructor(tokens: readonly Token[], source: string) {
    this.tokens = tokens;
    this.source = source;
  }

  get done(): boolean { return this.at >= this.tokens.length; }
  peek(ahead = 0): Token | undefined { return this.tokens[this.at + ahead]; }

  next(): Token {
    const token = this.tokens[this.at];
    if (!token) throw new Unread("The statement ends early.");
    this.at += 1;
    return token;
  }

  isWord(word: string, ahead = 0): boolean {
    const token = this.peek(ahead);
    return token?.kind === "word" && token.text.toUpperCase() === word;
  }

  isPunct(text: string, ahead = 0): boolean {
    const token = this.peek(ahead);
    return token?.kind === "punct" && token.text === text;
  }

  accept(...words: readonly string[]): boolean {
    if (!words.every((word, index) => this.isWord(word, index))) return false;
    this.at += words.length;
    return true;
  }

  acceptPunct(text: string): boolean {
    if (!this.isPunct(text)) return false;
    this.at += 1;
    return true;
  }

  expect(...words: readonly string[]): void {
    if (!this.accept(...words)) throw new Unread(`Expected ${words.join(" ")}.`);
  }

  expectPunct(text: string): void {
    if (!this.acceptPunct(text)) throw new Unread(`Expected ${text}.`);
  }

  name(): Token {
    const token = this.next();
    if (token.kind !== "word" && token.kind !== "quoted") throw new Unread(`Expected a name, found ${token.text}.`);
    return token;
  }

  /** A name with its schema, as written apart from quotes. */
  qualified(): { text: string; span: Span } {
    const first = this.name();
    let text = first.text;
    let to = first.to;
    while (this.isPunct(".")) {
      this.next();
      const part = this.name();
      text += `.${part.text}`;
      to = part.to;
    }
    return { text, span: { from: first.from, to } };
  }

  /** Skips a balanced group from its opening paren, and returns its inside as written. */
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
  brackets(): number {
    let depth = 0;
    for (;;) {
      if (this.done) throw new Unread("A [ is never closed.");
      const token = this.next();
      if (token.kind === "punct" && token.text === "[") depth += 1;
      if (token.kind === "punct" && token.text === "]") depth -= 1;
      if (depth === 0) return token.to;
    }
  }

  /** Reads tokens up to a stop at this depth, without taking it. */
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

  list(): string[] {
    this.expectPunct("(");
    const names: string[] = [];
    do {
      const name = this.name();
      names.push(name.text);
    } while (this.acceptPunct(","));
    this.expectPunct(")");
    return names;
  }
}

const constraintStart = new Set(["CONSTRAINT", "NOT", "NULL", "DEFAULT", "PRIMARY", "UNIQUE", "CHECK", "REFERENCES", "GENERATED", "COLLATE", "DEFERRABLE", "INITIALLY"]);
const atConstraint = (cursor: Cursor): boolean => cursor.peek()?.kind === "word" && constraintStart.has(cursor.peek()?.text.toUpperCase() ?? "");
const atElementEnd = (cursor: Cursor): boolean => cursor.isPunct(",") || cursor.isPunct(")");

function foreignKey(cursor: Cursor, name: string | undefined, columns: readonly string[], from: number): Constraint {
  cursor.expect("REFERENCES");
  const table = cursor.qualified().text;
  const refColumns = cursor.isPunct("(") ? cursor.list() : [];
  let onDelete: string | undefined;
  let onUpdate: string | undefined;
  let deferrable: boolean | undefined;
  const action = (): string => (cursor.accept("SET", "NULL") ? "SET NULL" : cursor.accept("SET", "DEFAULT") ? "SET DEFAULT" : cursor.accept("NO", "ACTION") ? "NO ACTION" : cursor.next().text.toUpperCase());
  for (;;) {
    if (cursor.accept("ON", "DELETE")) onDelete = action();
    else if (cursor.accept("ON", "UPDATE")) onUpdate = action();
    else if (cursor.accept("MATCH")) cursor.next();
    else if (cursor.accept("NOT", "DEFERRABLE")) deferrable = false;
    else if (cursor.accept("DEFERRABLE")) deferrable = true;
    else if (cursor.accept("INITIALLY")) cursor.next();
    else if (cursor.accept("NOT", "VALID")) continue;
    else break;
  }
  const to = cursor.tokens[cursor.at - 1]?.to ?? from;
  return { kind: "foreignKey", name, columns, table, refColumns, onDelete, onUpdate, deferrable, span: { from, to } };
}

/** PRIMARY KEY, UNIQUE, CHECK, FOREIGN KEY or EXCLUDE, at table level. */
function tableConstraint(cursor: Cursor): Constraint {
  const from = cursor.peek()?.from ?? 0;
  const name = cursor.accept("CONSTRAINT") ? cursor.name().text : undefined;
  const end = (): number => cursor.tokens[cursor.at - 1]?.to ?? from;
  const tail = (): void => {
    for (;;) {
      if (cursor.accept("NOT", "VALID") || cursor.accept("NO", "INHERIT") || cursor.accept("NOT", "DEFERRABLE") || cursor.accept("DEFERRABLE")) continue;
      if (cursor.accept("INITIALLY")) { cursor.next(); continue; }
      return;
    }
  };
  if (cursor.accept("PRIMARY", "KEY")) {
    const columns = cursor.list();
    tail();
    return { kind: "primaryKey", name, columns, span: { from, to: end() } };
  }
  if (cursor.accept("UNIQUE")) {
    const nullsNotDistinct = cursor.accept("NULLS", "NOT", "DISTINCT") ? true : undefined;
    if (!nullsNotDistinct) cursor.accept("NULLS", "DISTINCT");
    const columns = cursor.list();
    tail();
    return { kind: "unique", name, columns, nullsNotDistinct, span: { from, to: end() } };
  }
  if (cursor.accept("CHECK")) {
    const expression = cursor.group().text;
    tail();
    return { kind: "check", name, expression, span: { from, to: end() } };
  }
  if (cursor.accept("FOREIGN", "KEY")) return foreignKey(cursor, name, cursor.list(), from);
  if (cursor.accept("EXCLUDE")) {
    const text = cursor.until(atElementEnd);
    return { kind: "exclude", name, text, span: { from, to: end() } };
  }
  throw new Unread("A constraint Margin does not read.");
}

const multiWordTypes: readonly (readonly string[])[] = [["DOUBLE", "PRECISION"], ["CHARACTER", "VARYING"], ["BIT", "VARYING"]];

function columnType(cursor: Cursor): { type: string; params: string[]; span: Span } {
  const first = cursor.peek();
  if (!first) throw new Unread("A column has no type.");
  let type = "";
  for (const words of multiWordTypes) if (cursor.accept(...words)) type = words.join(" ").toLowerCase();
  if (!type) type = cursor.qualified().text;
  const params = cursor.isPunct("(") ? cursor.group().text.split(",").map((part) => part.trim()) : [];
  if (cursor.accept("WITH", "TIME", "ZONE")) type += " with time zone";
  else if (cursor.accept("WITHOUT", "TIME", "ZONE")) type += " without time zone";
  while (cursor.isPunct("[")) {
    cursor.next();
    if (cursor.peek()?.kind === "number") cursor.next();
    cursor.expectPunct("]");
    type += "[]";
  }
  return { type, params, span: { from: first.from, to: cursor.tokens[cursor.at - 1]?.to ?? first.to } };
}

function column(cursor: Cursor, constraints: Constraint[]): Column {
  const nameToken = cursor.name();
  const { type, params, span: typeSpan } = columnType(cursor);
  let notNull = false;
  let fallback: string | undefined;
  let extra = "";
  while (!cursor.done && !atElementEnd(cursor)) {
    const from = cursor.peek()?.from ?? 0;
    const name = cursor.accept("CONSTRAINT") ? cursor.name().text : undefined;
    const end = (): number => cursor.tokens[cursor.at - 1]?.to ?? from;
    if (cursor.accept("NOT", "NULL")) notNull = true;
    else if (cursor.accept("NULL")) continue;
    else if (cursor.accept("DEFAULT")) fallback = cursor.until((c) => atElementEnd(c) || atConstraint(c));
    else if (cursor.accept("PRIMARY", "KEY")) { notNull = true; constraints.push({ kind: "primaryKey", name, columns: [nameToken.text], span: { from, to: end() } }); }
    else if (cursor.accept("UNIQUE")) {
      const nullsNotDistinct = cursor.accept("NULLS", "NOT", "DISTINCT") ? true : undefined;
      constraints.push({ kind: "unique", name, columns: [nameToken.text], nullsNotDistinct, span: { from, to: end() } });
    } else if (cursor.accept("CHECK")) {
      const expression = cursor.group().text;
      cursor.accept("NO", "INHERIT");
      constraints.push({ kind: "check", name, expression, span: { from, to: end() } });
    } else if (cursor.isWord("REFERENCES")) constraints.push(foreignKey(cursor, name, [nameToken.text], from));
    else if (cursor.accept("COLLATE")) cursor.qualified();
    else {
      // The first word always moves on, since it may be one that stops `until`.
      const first = cursor.isPunct("(") ? cursor.group().text : cursor.next().text;
      extra += `${first} ${cursor.until((c) => atElementEnd(c) || atConstraint(c))} `;
    }
  }
  return { name: nameToken.text, type, params, notNull, default: fallback, extra: extra.trim() || undefined, span: { from: nameToken.from, to: cursor.tokens[cursor.at - 1]?.to ?? nameToken.to }, nameSpan: { from: nameToken.from, to: nameToken.to }, typeSpan };
}

function createTable(cursor: Cursor, span: Span): Statement {
  cursor.accept("IF", "NOT", "EXISTS");
  const { text: name, span: nameSpan } = cursor.qualified();
  const columns: Column[] = [];
  const constraints: Constraint[] = [];
  if (cursor.isWord("AS")) throw new Unread("A table built from a query.");
  if (cursor.accept("PARTITION", "OF")) {
    const options = `PARTITION OF ${cursor.until(() => false)}`;
    return { kind: "table", table: { name, columns, constraints, options, span, nameSpan }, span };
  }
  cursor.expectPunct("(");
  while (!cursor.isPunct(")")) {
    if (cursor.done) throw new Unread("A ( is never closed.");
    if (["CONSTRAINT", "PRIMARY", "FOREIGN", "UNIQUE", "CHECK", "EXCLUDE"].some((word) => cursor.isWord(word))) constraints.push(tableConstraint(cursor));
    else if (cursor.isWord("LIKE")) throw new Unread("A table copied with LIKE.");
    else columns.push(column(cursor, constraints));
    if (!cursor.acceptPunct(",")) break;
  }
  cursor.expectPunct(")");
  const options = cursor.until(() => false) || undefined;
  return { kind: "table", table: { name, columns, constraints, options, span, nameSpan }, span };
}

function createIndex(cursor: Cursor, unique: boolean, span: Span): Statement {
  cursor.accept("CONCURRENTLY");
  cursor.accept("IF", "NOT", "EXISTS");
  const name = cursor.isWord("ON") ? undefined : cursor.name().text;
  cursor.expect("ON");
  cursor.accept("ONLY");
  const table = cursor.qualified().text;
  const method = cursor.accept("USING") ? cursor.name().text : undefined;
  const parts = cursor.group().text;
  const columns = parts.split(",").map((part) => part.trim());
  const include = cursor.accept("INCLUDE") ? cursor.list() : undefined;
  const nullsNotDistinct = cursor.accept("NULLS", "NOT", "DISTINCT") ? true : undefined;
  if (!nullsNotDistinct) cursor.accept("NULLS", "DISTINCT");
  if (cursor.accept("WITH")) cursor.group();
  if (cursor.accept("TABLESPACE")) cursor.name();
  const where = cursor.accept("WHERE") ? cursor.until(() => false) : undefined;
  if (!cursor.done) throw new Unread("More after the index than Margin reads.");
  return { kind: "index", index: { name, table, columns, unique, where, method, include, nullsNotDistinct, span }, span };
}

function create(cursor: Cursor, span: Span): Statement {
  cursor.expect("CREATE");
  cursor.accept("GLOBAL");
  cursor.accept("LOCAL");
  if (cursor.accept("TEMPORARY") || cursor.accept("TEMP") || cursor.accept("UNLOGGED") || cursor.isWord("TABLE")) {
    cursor.expect("TABLE");
    return createTable(cursor, span);
  }
  if (cursor.accept("UNIQUE", "INDEX")) return createIndex(cursor, true, span);
  if (cursor.accept("INDEX")) return createIndex(cursor, false, span);
  if (cursor.accept("TYPE")) {
    const name = cursor.qualified().text;
    cursor.expect("AS", "ENUM");
    const values = cursor.group().text.split(",").map((part) => part.trim().replace(/^'|'$/g, "").replaceAll("''", "'"));
    return { kind: "enum", name, values, span };
  }
  throw new Unread("Margin does not read this statement yet.");
}

function alter(cursor: Cursor, span: Span): Statement {
  cursor.expect("ALTER", "TABLE");
  cursor.accept("IF", "EXISTS");
  cursor.accept("ONLY");
  const table = cursor.qualified().text;
  if (!cursor.isWord("ADD") || !cursor.isWord("CONSTRAINT", 1)) throw new Unread("Margin reads ADD CONSTRAINT only.");
  cursor.next();
  const constraint = tableConstraint(cursor);
  if (!cursor.done) throw new Unread("More after the constraint than Margin reads.");
  return { kind: "addConstraint", table, constraint, span };
}

function comment(cursor: Cursor, span: Span): Statement {
  cursor.expect("COMMENT", "ON");
  const target = cursor.until((c) => c.isWord("IS"));
  cursor.expect("IS");
  const value = cursor.next();
  if (value.kind !== "string" || value.open) throw new Unread("A comment needs a closed string.");
  return { kind: "comment", target, text: value.text, span };
}

const queryWords = new Set(["SELECT", "WITH", "INSERT", "UPDATE", "DELETE", "VALUES", "MERGE", "TABLE"]);

function statement(tokens: readonly Token[], source: string, span: Span): Statement {
  const cursor = new Cursor(tokens, source);
  const text = source.slice(span.from, span.to);
  if (tokens.some((token) => token.open)) return { kind: "unknown", text, span, reason: "A string or name is never closed." };
  try {
    if (cursor.isWord("CREATE")) return create(cursor, span);
    if (cursor.isWord("ALTER") && cursor.isWord("TABLE", 1)) return alter(cursor, span);
    if (cursor.isWord("COMMENT")) return comment(cursor, span);
    if (queryWords.has(tokens[0]?.text.toUpperCase() ?? "")) return { kind: "query", text, span };
  } catch (error) {
    if (error instanceof Unread) return { kind: "unknown", text, span, reason: error.message };
    throw error;
  }
  return { kind: "unknown", text, span, reason: "Margin does not read this statement yet." };
}

/** Splits on every top-level semicolon. A semicolon never sits inside parens outside a string, so one missing ) costs one statement. */
export function statements(source: string, offset = 0): Statement[] {
  const tokens = lex(source);
  const found: Statement[] = [];
  let start = 0;
  const flush = (end: number, to: number): void => {
    const part = tokens.slice(start, end);
    const first = part[0];
    if (first) found.push(statement(part, source, { from: first.from, to }));
    start = end + 1;
  };
  tokens.forEach((token, index) => {
    if (token.kind === "punct" && token.text === ";") flush(index, token.to);
  });
  const last = tokens.at(-1);
  if (last && start < tokens.length) flush(tokens.length, last.to);
  return offset === 0 ? found : found.map((one) => ({ ...one, span: { from: one.span.from + offset, to: one.span.to + offset } }));
}
