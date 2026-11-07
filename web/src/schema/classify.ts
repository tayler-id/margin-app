import { lex, type Token } from "./lexer";

/** How much a statement can change. The class decides when to ask, and never what is safe (SPEC "Databases"). */
export type StatementClass = "read" | "write" | "schema" | "unknown";

export interface Classified {
  cls: StatementClass;
  /** The operation in the words the sheet shows, such as `DELETE` or `SELECT INTO`. */
  operation: string;
  /** The tables it names as a target, as written. */
  tables: readonly string[];
}

const strength: Readonly<Record<StatementClass, number>> = { read: 0, write: 1, unknown: 1, schema: 2 };

const schemaWords = new Set(["CREATE", "ALTER", "DROP", "TRUNCATE", "COMMENT", "GRANT", "REVOKE", "REINDEX", "VACUUM", "CLUSTER", "REFRESH", "ANALYZE"]);
const writeWords = new Set(["INSERT", "UPDATE", "DELETE", "MERGE"]);
const readWords = new Set(["SHOW", "VALUES", "TABLE", "DESCRIBE"]);

/** A name with its schema, starting at `at`. */
function nameAt(tokens: readonly Token[], at: number): string | undefined {
  let index = at;
  let name = "";
  for (;;) {
    const token = tokens[index];
    if (token?.kind !== "word" && token?.kind !== "quoted") return name || undefined;
    name += token.text;
    if (tokens[index + 1]?.text !== "." || tokens[index + 1]?.kind !== "punct") return name;
    name += ".";
    index += 2;
  }
}

/** The word after `IF [NOT] EXISTS` or `ONLY`, where a target's name starts. */
function afterModifiers(tokens: readonly Token[], at: number): number {
  let index = at;
  if (tokens[index]?.upper === "IF") index += tokens[index + 1]?.upper === "NOT" ? 3 : 2;
  if (tokens[index]?.upper === "ONLY") index += 1;
  return index;
}

/** The first data-changing verb at any depth, which is what `WITH d AS (DELETE ...)` hides. `FOR UPDATE` counts, since it takes locks. */
function writeIn(tokens: readonly Token[]): number {
  return tokens.findIndex(({ upper }) => upper !== undefined && writeWords.has(upper));
}

function targetOf(tokens: readonly Token[], verb: number): string | undefined {
  const word = tokens[verb]?.upper;
  if (word === "UPDATE") return nameAt(tokens, afterModifiers(tokens, verb + 1));
  // INSERT INTO, DELETE FROM and MERGE INTO all put one word before the name.
  return nameAt(tokens, afterModifiers(tokens, verb + 2));
}

function explain(tokens: readonly Token[]): Classified {
  let at = 1;
  let analyze = false;
  if (tokens[at]?.kind === "punct" && tokens[at]?.text === "(") {
    at += 1;
    while (at < tokens.length && tokens[at]?.text !== ")") {
      const value = tokens[at + 1]?.upper;
      if (tokens[at]?.upper === "ANALYZE" && value !== "FALSE" && value !== "OFF" && value !== "0") analyze = true;
      at += 1;
    }
    at += 1;
  } else {
    while (tokens[at]?.upper === "ANALYZE" || tokens[at]?.upper === "VERBOSE") {
      if (tokens[at]?.upper === "ANALYZE") analyze = true;
      at += 1;
    }
  }
  if (!analyze) return { cls: "read", operation: "EXPLAIN", tables: [] };
  const inner = one(tokens.slice(at));
  return { ...inner, operation: `EXPLAIN ANALYZE ${inner.operation}` };
}

function copy(tokens: readonly Token[]): Classified {
  const tables = tokens[1]?.text === "(" ? [] : [nameAt(tokens, 1) ?? ""].filter(Boolean);
  const to = tokens.findIndex(({ upper }, index) => upper === "TO" && index > 0);
  const toStdout = to !== -1 && tokens[to + 1]?.upper === "STDOUT";
  // COPY ... TO a file writes on the server, and COPY ... FROM writes the table.
  return toStdout ? { cls: "read", operation: "COPY TO STDOUT", tables } : { cls: "write", operation: "COPY", tables };
}

function one(tokens: readonly Token[]): Classified {
  const first = tokens[0]?.upper;
  if (!first || tokens.some(({ open }) => open)) return { cls: "unknown", operation: first ?? "unknown", tables: [] };
  if (first === "EXPLAIN") return explain(tokens);
  if (first === "COPY") return copy(tokens);
  if (schemaWords.has(first)) {
    const kind = tokens[1]?.upper;
    const target = kind === "TABLE" ? nameAt(tokens, afterModifiers(tokens, 2)) : first === "TRUNCATE" ? nameAt(tokens, afterModifiers(tokens, 1)) : undefined;
    return { cls: "schema", operation: kind && first !== "TRUNCATE" ? `${first} ${kind}` : first, tables: target ? [target] : [] };
  }
  if (first === "SELECT" || first === "WITH") {
    const verb = writeIn(tokens);
    if (verb !== -1) {
      const target = targetOf(tokens, verb);
      return { cls: "write", operation: tokens[verb]?.upper ?? first, tables: target ? [target] : [] };
    }
    // `SELECT ... INTO x` makes a table. At any depth, since a wrong answer here only asks first.
    const into = tokens.findIndex(({ upper }) => upper === "INTO");
    if (into !== -1) {
      const target = nameAt(tokens, into + 1);
      return { cls: "write", operation: "SELECT INTO", tables: target ? [target] : [] };
    }
    return { cls: "read", operation: first, tables: [] };
  }
  if (writeWords.has(first)) {
    const target = targetOf(tokens, 0);
    return { cls: "write", operation: first, tables: target ? [target] : [] };
  }
  if (readWords.has(first)) return { cls: "read", operation: first, tables: [] };
  // SET can turn a server's read-only default off, so it is never a read.
  if (first === "SET" || first === "RESET") return { cls: "write", operation: first, tables: [] };
  return { cls: "unknown", operation: first, tables: [] };
}

/** Each statement of a block, in order. Comments and strings hide nothing, since the lexer reads them. */
export function classify(sql: string): Classified[] {
  const found: Classified[] = [];
  let part: Token[] = [];
  for (const token of lex(sql)) {
    if (token.kind === "punct" && token.text === ";") {
      if (part.length > 0) found.push(one(part));
      part = [];
    } else part.push(token);
  }
  if (part.length > 0) found.push(one(part));
  return found;
}

/** What a script counts as. An unknown statement counts as a write. */
export function strongest(list: readonly Classified[]): StatementClass {
  let held: StatementClass = "read";
  for (const { cls } of list) if (strength[cls] > strength[held]) held = cls;
  return held;
}

/** Whether a script changes anything, as far as Margin can tell. */
export function asksFirst(list: readonly Classified[]): boolean {
  return strongest(list) !== "read";
}
