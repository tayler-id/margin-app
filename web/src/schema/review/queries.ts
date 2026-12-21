import { defaultSchemaConfig } from "../config";
import { lex } from "../lexer";
import type { Column, NameKey, SchemaModel, Table } from "../model";
import { keyOf } from "../parse";
import { declaredUnread } from "../rules/walk";
import { everyGroup, groupsOf, isGroup, isPunct, refAt, refBefore, sourcesOf, verbOf, withNames, word, type ColumnRef, type Group, type Item, type Source } from "./query";
import type { ReviewFinding, ReviewInput, ReviewRule, ReviewRuleId } from "./rule";
import { indexesOf, indexName, nullable, settledTables, sized } from "./walk";

/** One query of the note as its groups, with what its rules ask more than once. */
interface Query {
  readonly root: Group;
  readonly groups: readonly Group[];
  /** Names that are tables to the query and that the note cannot be asked about: a WITH's, a view's, a table Margin does not read. */
  readonly unreadable: ReadonlySet<NameKey>;
}

function queriesOf({ note, model }: ReviewInput): Query[] {
  const { relations } = declaredUnread(model.statements);
  return model.statements.flatMap((one) => {
    if (one.kind !== "query") return [];
    const root = groupsOf(lex(note, one.span.from, one.span.to));
    return [{ root, groups: everyGroup(root), unreadable: new Set([...withNames(root), ...relations]) }];
  });
}

type Made = Pick<ReviewFinding, "severity" | "title" | "span"> & Partial<Pick<ReviewFinding, "fix" | "evidence">>;

/** A rule over queries: `find` gives what it sees in one query, and the rule's own words fill in the rest. */
function queryRule(id: ReviewRuleId, about: string, explanation: string, find: (query: Query, input: ReviewInput) => readonly Made[]): ReviewRule {
  return {
    id,
    category: "queries",
    evidence: "inferred",
    about,
    explanation,
    run: (input) => queriesOf(input).flatMap((query) => find(query, input).map((made) => ({ rule: id, category: "queries" as const, evidence: "inferred" as const, explanation, ...made }))),
  };
}

const ownWords = (group: Group): (string | undefined)[] => group.items.map(word);

export const writeNoWhere = queryRule(
  "write-no-where",
  "An UPDATE or a DELETE with no WHERE.",
  "With no WHERE the statement reaches every row of the table. That is sometimes meant, and far more often it is a WHERE that was lost in an edit. If every row is meant, nothing needs to change.",
  ({ groups }, { note }) =>
    groups.flatMap((group) => {
      const verb = verbOf(group);
      if (!verb || (verb.verb !== "UPDATE" && verb.verb !== "DELETE") || ownWords(group).includes("WHERE")) return [];
      const table = sourcesOf(group, note)[0]?.text;
      const does = verb.verb === "UPDATE" ? "changes" : "removes";
      return [{ severity: "warning" as const, title: `This ${verb.verb} has no WHERE, so it ${does} every row${table ? ` of ${table}` : ""}`, span: { from: verb.token.from, to: verb.token.to } }];
    }),
);

/** After SET an = assigns, until one of the others begins a condition or a value of its own. */
const clauses = new Set(["SET", "WHERE", "WHEN", "ON", "RETURNING"]);

export const equalsNull = queryRule(
  "equals-null",
  "A comparison with NULL written with =, <> or !=.",
  "NULL stands for a value that is not known, so = NULL and <> NULL are never true, whatever the column holds, and the query finds no row. IS NULL and IS NOT NULL ask what was meant. After SET, = NULL is an assignment and is left alone.",
  ({ groups }, { note }) =>
    groups.flatMap(({ items }) =>
      items.flatMap((item, at): Made[] => {
        const next = items[at + 1];
        if (isGroup(item) || isGroup(next) || item.kind !== "punct" || !["=", "<>", "!="].includes(item.text) || word(next) !== "NULL" || next === undefined) return [];
        let back = at - 1;
        while (back >= 0 && !clauses.has(word(items[back]) ?? "")) back -= 1;
        if (word(items[back]) === "SET") return [];
        const written = note.slice(item.from, item.to);
        return [{ severity: "warning", title: `${written} NULL is never true, so this finds no row`, span: { from: item.from, to: next.to }, fix: [{ from: item.from, to: next.to, insert: written === "=" ? "IS NULL" : "IS NOT NULL" }] }];
      }),
    ),
);

/** The table a column belongs to among those a group and the groups above it name. */
function sourceOf(ref: ColumnRef, group: Group, note: string, model: SchemaModel): Source | undefined {
  const scopes = [group, ...group.above].map((each) => sourcesOf(each, note));
  if (ref.qualifier) {
    const called = keyOf([ref.qualifier]);
    return scopes.flat().find((source) => source.called === called);
  }
  // A bare name belongs to the one table that has such a column, or to the only table there is.
  const own = scopes[0] ?? [];
  const having = own.filter((source) => model.tables.get(source.key)?.columns.some(({ key }) => key === keyOf([ref.column])));
  return having.length === 1 ? having[0] : own.length === 1 ? own[0] : undefined;
}

const columnOf = (table: Table, ref: ColumnRef): Column | undefined => table.columns.find(({ key }) => key === keyOf([ref.column]));

const cannot = (what: string, table: string): string => `Cannot determine from the note ${what}, since the note does not define ${table}`;

export const notInNullable = queryRule(
  "not-in-nullable",
  "NOT IN over a subquery whose column can be null.",
  "A NOT IN whose list holds a null is never true. For a value that is in none of the others the answer is not known, since the null might have been it. So one null in the subquery's column makes the whole NOT IN find no row. NOT EXISTS has no such trap, and neither has the same subquery with WHERE column IS NOT NULL.",
  ({ groups, unreadable }, { note, model }) =>
    groups.flatMap((group): Made[] => {
      const { items, before } = group;
      const outer = group.above[0]?.items ?? [];
      const at = outer.indexOf(group);
      const not = outer[at - 2];
      if (word(before) !== "IN" || word(not) !== "NOT" || not === undefined || isGroup(not) || before === undefined || isGroup(before) || verbOf(group)?.verb !== "SELECT") return [];
      const from = ownWords(group).indexOf("FROM");
      const ref = from > 0 ? refBefore(items, from) : undefined;
      // One column and nothing else: SELECT, perhaps DISTINCT, then the name.
      if (!ref || from - (ref.qualifier ? 3 : 1) !== (word(items[1]) === "DISTINCT" ? 2 : 1)) return [];
      const source = sourceOf(ref, group, note, model);
      if (!source || unreadable.has(source.key)) return [];
      const table = model.tables.get(source.key);
      if (!table) return [{ severity: "info", evidence: "needsContext", title: cannot(`whether ${source.text}.${ref.column.text} can be null`, source.text), span: source.span }];
      const column = columnOf(table, ref);
      const guarded = items.some((item, index) => word(item) === "IS" && word(items[index + 1]) === "NOT" && word(items[index + 2]) === "NULL" && refBefore(items, index)?.column.text === ref.column.text);
      if (!column || !nullable(table, column) || guarded) return [];
      return [{ severity: "warning", title: `NOT IN over ${table.name}.${column.name}, which can be null, finds no row once one of them is null`, span: { from: not.from, to: before.to } }];
    }),
);

export const limitNoOrder = queryRule(
  "limit-no-order",
  "A LIMIT or an OFFSET with no ORDER BY.",
  "Without ORDER BY the database gives rows in whatever order it comes to them, and that order moves: in PostgreSQL an update alone puts a row somewhere else. So LIMIT takes whichever rows come first that time and OFFSET skips whichever, and two pages can repeat a row or miss one. Order by something that tells every row apart, such as the key.",
  ({ groups }) =>
    groups.flatMap((group) => {
      const words = ownWords(group);
      const ordered = words.some((text, at) => text === "ORDER" && words[at + 1] === "BY");
      const cut = group.items.find((item) => word(item) === "LIMIT" || word(item) === "OFFSET" || word(item) === "FETCH");
      if (ordered || cut === undefined || isGroup(cut) || !["SELECT", "VALUES"].includes(verbOf(group)?.verb ?? "")) return [];
      return [{ severity: "info" as const, title: `${word(cut) ?? "LIMIT"} with no ORDER BY takes whichever rows come first`, span: { from: cut.from, to: cut.to } }];
    }),
);

/** The words that end what stands after FROM. */
const afterFrom = new Set("WHERE GROUP ORDER LIMIT OFFSET UNION EXCEPT INTERSECT HAVING WINDOW FOR FETCH RETURNING".split(" "));

export const selectStar = queryRule(
  "select-star",
  "SELECT * that reads a table, other than under EXISTS.",
  "SELECT * reads every column the table has now and every one added later, so the query's result changes when the table does, and columns travel that nobody reads. Name the columns the query needs. Under EXISTS the list is not what is asked for, and count(*) counts rows, so neither is raised.",
  ({ root, groups }, { note, model }) => {
    const withs = withNames(root);
    const settled = new Set(settledTables(model).map(({ key }) => key));
    return groups.flatMap((group): Made[] => {
      const verb = verbOf(group);
      if (verb?.verb !== "SELECT" || word(group.before) === "EXISTS") return [];
      const { items } = group;
      const words = ownWords(group);
      const from = words.indexOf("FROM", verb.at);
      const end = from < 0 ? items.length : from;
      // A WITH's query is no table, and its name hides a table of the same name. A subquery and a function are passed over already.
      const sources = sourcesOf(group, note).filter(({ key }) => !withs.has(key));
      // What stands after FROM, as far as the next clause. One table alone there is all the star reads.
      const until = items.findIndex((item, at) => at > from && afterFrom.has(word(item) ?? ""));
      const inFrom = from < 0 ? [] : items.slice(from + 1, until < 0 ? items.length : until);
      const only = sources.length === 1 && inFrom.every((item) => !isGroup(item) && !isPunct(item, ",") && word(item) !== "JOIN") ? sources[0] : undefined;
      // The note holds every column of a table it defines whole. One that takes columns from a parent, or that an ALTER TABLE it cannot read touched, may have more.
      const table = only && settled.has(only.key) ? model.tables.get(only.key) : undefined;
      return items.slice(0, end).flatMap((item, at): Made[] => {
        if (at <= verb.at || isGroup(item) || !isPunct(item, "*")) return [];
        const before = items[at - 1];
        const starts = at - 1 === verb.at || word(before) === "DISTINCT" || word(before) === "ALL" || isPunct(before, ",");
        if (!starts && !isPunct(before, ".")) return [];
        // Over a WITH's query, a subquery or a function the star reads the columns that names, and none is added later.
        const owner = items[at - 2];
        const ofTable = owner !== undefined && !isGroup(owner) && (owner.kind === "word" || owner.kind === "quoted") && sources.some(({ called }) => called === keyOf([owner]));
        if (starts ? from >= 0 && sources.length === 0 : !ofTable) return [];
        // With one table that the note defines, and * as the whole list, the fix is that table's columns.
        const whole = starts && at - 1 === verb.at && at + 1 === end;
        const fix = table && whole ? [{ from: item.from, to: item.to, insert: table.columns.map(({ nameSpan }) => note.slice(nameSpan.from, nameSpan.to)).join(", ") }] : undefined;
        return [{ severity: "info", title: `SELECT * takes every column${only ? ` of ${only.text}` : ""}, and any added later`, span: { from: item.from, to: item.to }, ...(fix ? { fix } : {}) }];
      });
    });
  },
);

/** The words that end the conditions a WHERE or an ON began. */
const afterConditions = new Set("GROUP ORDER LIMIT OFFSET FETCH RETURNING UNION EXCEPT INTERSECT WINDOW FOR JOIN INNER LEFT RIGHT FULL CROSS NATURAL HAVING SET FROM".split(" "));
const compares = new Set(["=", "<", ">", "<=", ">="]);

/** Each column a group's WHERE or ON compares, with which of the two it stood in. */
function compared(items: readonly Item[]): { ref: ColumnRef; joined: boolean }[] {
  const found: { ref: ColumnRef; joined: boolean }[] = [];
  let zone: "WHERE" | "ON" | undefined;
  for (const [at, item] of items.entries()) {
    const text = word(item);
    if (text === "WHERE" || text === "ON") zone = text;
    else if (text !== undefined && afterConditions.has(text)) zone = undefined;
    if (zone === undefined || isGroup(item)) continue;
    const operator = item.kind === "punct" && compares.has(item.text);
    if (!operator && text !== "IN" && text !== "BETWEEN") continue;
    // x NOT IN and x NOT BETWEEN have their column one word further back.
    const left = refBefore(items, word(items[at - 1]) === "NOT" ? at - 1 : at);
    const right = operator ? refAt(items, at + 1) : undefined;
    for (const ref of [left, right]) if (ref) found.push({ ref, joined: zone === "ON" });
  }
  return found;
}

/** Whether an index with no WHERE, a primary key or a unique constraint starts with the column. */
function served(model: SchemaModel, table: Table, column: Column): boolean {
  return (
    indexesOf(model, table).some((index) => index.where === undefined && index.parts[0]?.column?.key === column.key) ||
    table.constraints.some((each) => (each.kind === "primaryKey" || each.kind === "unique") && each.columns[0]?.key === column.key)
  );
}

export const filterNoIndex = queryRule(
  "filter-no-index",
  "A column a query filters or joins on that no index of its table starts with.",
  "A WHERE or a join on a column with no index reads the whole table to find its rows, each time the query runs. An index that starts with the column lets the database go to them. A table of a few rows is read whole either way, and an index is one more thing to keep up on every write, so this is a note and the size of the table decides.",
  ({ groups, unreadable }, input) => {
    const { note, model, naming } = input;
    const seen = new Set<string>();
    return groups.flatMap((group) =>
      compared(group.items).flatMap(({ ref, joined }): Made[] => {
        const source = sourceOf(ref, group, note, model);
        if (!source || unreadable.has(source.key)) return [];
        const table = model.tables.get(source.key);
        // One finding for a table or a column in a query, at the first place the query names it.
        const once = (key: string): boolean => (seen.has(key) ? false : (seen.add(key), true));
        if (!table) {
          // TRUE = paid compares a value, and the value is no column to ask about.
          if (["NULL", "TRUE", "FALSE"].includes(word(ref.column) ?? "") || !once(source.key)) return [];
          return [{ severity: "info", evidence: "needsContext", title: cannot(`whether an index serves ${source.text}.${ref.column.text}`, source.text), span: source.span }];
        }
        const column = columnOf(table, ref);
        if (!column || served(model, table, column) || !once(`${table.key}.${column.key}`)) return [];
        const made = model.statements.find((one) => one.kind === "table" && one.table.key === table.key);
        const fix = made
          ? [{ from: made.span.to, to: made.span.to, insert: `\nCREATE INDEX ${indexName(naming.index ?? defaultSchemaConfig.naming.index, table, [column], model.dialect.maxIdentifier)} ON ${note.slice(table.nameSpan.from, table.nameSpan.to)} (${note.slice(column.nameSpan.from, column.nameSpan.to)});` }]
          : undefined;
        const size = sized(input, table);
        return [{ severity: size.severity, title: `${table.name}.${column.name} is ${joined ? "joined" : "filtered"} on, and no index starts with it${size.said}`, span: ref.span, ...(fix ? { fix } : {}) }];
      }),
    );
  },
);
