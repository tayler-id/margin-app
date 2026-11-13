import type { Token } from "../lexer";
import type { NameKey, Span } from "../model";
import { keyOf } from "../parse";

/** What a pair of parentheses holds, or a whole statement: its own tokens in order, with each inner pair as one item. */
export interface Group {
  readonly items: readonly Item[];
  /** From the opening parenthesis to the closing one, or the statement's own ends. */
  readonly span: Span;
  /** The item just before the opening parenthesis, such as EXISTS or IN. */
  readonly before?: Item;
  /** The groups this one sits in, nearest first. */
  readonly above: readonly Group[];
}

export type Item = Token | Group;

export const isGroup = (item: Item | undefined): item is Group => item !== undefined && "items" in item;
/** A word's text in upper case, or nothing for anything that is not a bare word. */
export const word = (item: Item | undefined): string | undefined => (item !== undefined && !isGroup(item) && item.kind === "word" ? (item.upper ?? item.text.toUpperCase()) : undefined);
export const isPunct = (item: Item | undefined, text: string): boolean => item !== undefined && !isGroup(item) && item.kind === "punct" && item.text === text;
const isName = (item: Item | undefined): item is Token => item !== undefined && !isGroup(item) && (item.kind === "word" || item.kind === "quoted");

/**
 * A query's tokens as groups (M23.2). It keeps no tree of the query's meaning: a rule asks a
 * group for its own words, and a pair of parentheses is one item, so a WHERE inside a subquery is
 * not taken for the outer query's.
 */
export function groupsOf(tokens: readonly Token[]): Group {
  let at = 0;
  const read = (open: Token | undefined, before: Item | undefined, above: readonly Group[]): Group => {
    const items: Item[] = [];
    const group: { items: Item[]; span: Span; before?: Item; above: readonly Group[] } = { items, span: { from: open?.from ?? tokens[0]?.from ?? 0, to: tokens.at(-1)?.to ?? 0 }, above, ...(before === undefined ? {} : { before }) };
    while (at < tokens.length) {
      const token = tokens[at];
      if (!token) break;
      at += 1;
      if (token.kind === "punct" && token.text === "(") items.push(read(token, items.at(-1), [group, ...above]));
      else if (token.kind === "punct" && token.text === ")" && open) {
        group.span = { from: open.from, to: token.to };
        return group;
      } else items.push(token);
    }
    return group;
  };
  return read(undefined, undefined, []);
}

/** A group and every group inside it, outermost first. */
export function everyGroup(group: Group): Group[] {
  return [group, ...group.items.flatMap((item) => (isGroup(item) ? everyGroup(item) : []))];
}

const verbs = new Set(["SELECT", "INSERT", "UPDATE", "DELETE", "MERGE", "VALUES"]);

/** What a group does, by the first of its own words that says: SELECT under a WITH, UPDATE and not the UPDATE of an ON CONFLICT. */
export function verbOf(group: Group): { verb: string; at: number; token: Token } | undefined {
  for (const [at, item] of group.items.entries()) {
    const text = word(item);
    if (text !== undefined && verbs.has(text) && !isGroup(item)) return { verb: text, at, token: item };
  }
  return undefined;
}

/** Words that end a table's place in FROM, so none of them is taken for its alias. */
const afterSource = new Set(
  "WHERE JOIN INNER LEFT RIGHT FULL CROSS NATURAL ON USING GROUP ORDER LIMIT OFFSET UNION EXCEPT INTERSECT SET RETURNING HAVING WINDOW FOR FETCH LATERAL TABLESAMPLE VALUES SELECT DEFAULT".split(" "),
);

/** A table a group reads or writes, with the name its columns are called by there. */
export interface Source {
  readonly key: NameKey;
  /** The table's name as the query writes it. */
  readonly text: string;
  readonly span: Span;
  /** The alias, or the table's own name, folded as SQL folds a name. */
  readonly called: NameKey;
}

/** The tables a group names after FROM, JOIN, UPDATE and USING. A subquery or a function in their place is passed over. */
export function sourcesOf(group: Group, note: string): Source[] {
  const { items } = group;
  const found: Source[] = [];
  const read = (start: number): number => {
    let at = start;
    while (word(items[at]) === "ONLY" || word(items[at]) === "LATERAL") at += 1;
    const first = items[at];
    const parts: Token[] = [];
    if (isGroup(first)) at += 1;
    else if (!isName(first) || afterSource.has(word(first) ?? "")) return at;
    else {
      parts.push(first);
      at += 1;
      while (isPunct(items[at], ".") && isName(items[at + 1])) {
        parts.push(items[at + 1] as Token);
        at += 2;
      }
    }
    // A name with parentheses after it is a function that gives rows, and not a table. Like a subquery it may have an alias, and the list goes on after it.
    const called = parts.length > 0 && isGroup(items[at]);
    if (called) at += 1;
    if (word(items[at]) === "AS") at += 1;
    const alias = items[at];
    const named = isName(alias) && !afterSource.has(word(alias) ?? "") ? alias : undefined;
    if (named) at += 1;
    const [head] = parts;
    const last = parts.at(-1);
    if (!called && head && last) found.push({ key: keyOf(parts), text: note.slice(head.from, last.to), span: { from: head.from, to: last.to }, called: keyOf([named ?? last]) });
    return at;
  };
  for (let at = 0; at < items.length; at += 1) {
    const text = word(items[at]);
    const writes = text === "UPDATE" && verbOf(group)?.at === at;
    if (text !== "FROM" && text !== "JOIN" && text !== "USING" && !writes) continue;
    // JOIN ... USING (column) names columns, which the parentheses already keep out.
    let next = read(at + 1);
    while (isPunct(items[next], ",")) next = read(next + 1);
    at = Math.max(at, next - 1);
  }
  return found;
}

/** A column a query names, with the name before its dot when it has one. */
export interface ColumnRef {
  readonly column: Token;
  readonly qualifier?: Token;
  readonly span: Span;
}

/**
 * The column that ends just before `end`, when what stands there is a name or a name, a dot and a
 * name. A schema before the table's name is passed over, since a table is called by its own name.
 */
export function refBefore(items: readonly Item[], end: number): ColumnRef | undefined {
  const column = items[end - 1];
  if (!isName(column)) return undefined;
  const qualifier = isPunct(items[end - 2], ".") ? items[end - 3] : undefined;
  if (qualifier !== undefined && !isName(qualifier)) return undefined;
  return qualifier ? { column, qualifier, span: { from: qualifier.from, to: column.to } } : { column, span: { from: column.from, to: column.to } };
}

/** The column that starts at `start`, unless parentheses follow it, which make it a function. */
export function refAt(items: readonly Item[], start: number): ColumnRef | undefined {
  if (!isName(items[start])) return undefined;
  let end = start + 1;
  while (isPunct(items[end], ".") && isName(items[end + 1])) end += 2;
  return isGroup(items[end]) ? undefined : refBefore(items, end);
}

/** The names a WITH gives its queries, anywhere in the statement. Each is a table to the query and none to the note. */
export function withNames(root: Group): ReadonlySet<NameKey> {
  const names = new Set<NameKey>();
  for (const { items } of everyGroup(root)) {
    for (const [at, item] of items.entries()) {
      if (!isGroup(item) || verbOf(item) === undefined) continue;
      let back = at - 1;
      while (word(items[back]) === "MATERIALIZED" || word(items[back]) === "NOT") back -= 1;
      if (word(items[back]) !== "AS") continue;
      // WITH name (columns) AS (...) has a list of columns between the name and AS.
      const named = isGroup(items[back - 1]) ? items[back - 2] : items[back - 1];
      if (isName(named)) names.add(keyOf([named]));
    }
  }
  return names;
}
